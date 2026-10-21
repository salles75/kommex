import { Injectable } from '@nestjs/common';
import type { MarketIntelligenceQuery, MarketIntelligenceReport, MarketListingReference } from '@kommex/contracts';
import { and, eq } from 'drizzle-orm';

import { DomainError } from '../common/http';
import { DatabaseService } from '../database/database.service';
import { marketplaceAccounts, products } from '../database/schema';
import { refreshMercadoLivreToken } from './mercado-livre';
import { MarketplaceCredentials } from './marketplace.credentials';
import { marketplaceSignal, readJson, remoteMessage } from './marketplace-http';
import {
  analyzeMarket,
  type CategoryNode,
  type ObservedListing,
} from './market-intelligence';
import { prepareListingBrowser } from './listing-browser';
import { mercadoLivreItemId, readPublicListing } from './listing-page';

const MLB_CATEGORY = /^MLB\d+$/;

@Injectable()
export class MarketIntelligenceService {
  constructor(
    private readonly database: DatabaseService,
    private readonly credentials: MarketplaceCredentials,
  ) {
    prepareListingBrowser();
  }

  async report(organizationId: string, query: MarketIntelligenceQuery): Promise<MarketIntelligenceReport> {
    const typed = query.q.trim();
    const product = query.productId ? await this.product(organizationId, query.productId) : null;
    const known = typed || product?.name || '';
    const [token, linked, earlyDiscovery, earlySuggestions] = await Promise.all([
      this.token(organizationId),
      query.link ? this.linkedListing(query.link) : Promise.resolve(null),
      known.length >= 2 ? this.discover(known) : Promise.resolve(null),
      known.length >= 2 ? this.suggest(known) : Promise.resolve([]),
    ]);
    const cost = query.cost ?? product?.costPrice ?? null;
    const price = query.price ?? (product ? String(product.price) : null);
    const reference = linked?.view ?? null;
    let text = known;
    let discovery = earlyDiscovery;
    let suggestions = earlySuggestions;
    if (!text && linked?.searchName) {
      text = linked.searchName;
      if (text.length >= 2) {
        const [found, suggested] = await Promise.all([this.discover(text), this.suggest(text)]);
        discovery = found;
        suggestions = suggested;
      }
    }

    let listings: ObservedListing[] = [];
    let totalResults: number | null = null;
    let limitation: string | null = null;

    if (text.length >= 2) {
      if (!token) {
        limitation =
          'A busca de anúncios do Mercado Livre não abre sem a conta da loja. Conecte o Mercado Livre em Anúncios para ver preços, vendedores e quantidades publicadas. A categoria, o volume de anúncios e a rentabilidade do seu preço já estão nesta tela.';
      } else {
        try {
          const sample = await this.search(token, text);
          listings = sample.listings;
          totalResults = sample.total;
        } catch (error) {
          limitation =
            error instanceof DomainError
              ? error.message
              : 'A conta conectada não conseguiu ler os anúncios do Mercado Livre agora.';
        }
      }
    }

    return analyzeMarket({
      query: text,
      connected: Boolean(token),
      limitation,
      discovery,
      suggestions,
      listings,
      totalResults,
      price,
      cost,
      reference,
    });
  }

  private async linkedListing(link: string): Promise<{ view: MarketListingReference; searchName: string }> {
    try {
      const page = await readPublicListing(link);
      return {
        searchName: page.searchName || page.title.slice(0, 80),
        view: {
          url: page.url,
          site: page.site,
          title: page.searchName || page.title,
          price: page.price,
          note: page.price ? null : 'A página abriu, mas o preço não estava nela.',
          yourPrice: null,
          difference: null,
          compared: null,
        },
      };
    } catch (error) {
      if (!(error instanceof DomainError) || !error.message.includes('tela de acesso')) throw error;
      const id = mercadoLivreItemId(link);
      const site = new URL(link).hostname.replace(/^www\./i, '');
      return {
        searchName: '',
        view: {
          url: link,
          site,
        title: id ? `Anúncio ${id}` : 'Anúncio',
        price: null,
        note: 'O Mercado Livre não mostrou o preço nesta consulta.',
        yourPrice: null,
        difference: null,
        compared: null,
      },
      };
    }
  }

  private async product(organizationId: string, productId: string) {
    const [product] = await this.database.db
      .select({
        name: products.name,
        price: products.price,
        costPrice: products.costPrice,
      })
      .from(products)
      .where(and(eq(products.organizationId, organizationId), eq(products.id, productId)))
      .limit(1);
    return product ?? null;
  }

  private async token(organizationId: string): Promise<string | null> {
    const [account] = await this.database.db
      .select()
      .from(marketplaceAccounts)
      .where(
        and(
          eq(marketplaceAccounts.organizationId, organizationId),
          eq(marketplaceAccounts.channel, 'MERCADO_LIVRE'),
          eq(marketplaceAccounts.active, true),
        ),
      )
      .limit(1);
    if (!account?.accessToken || !account.refreshToken) return null;
    if (account.expiresAt.getTime() > Date.now() + 60_000) return account.accessToken;
    try {
      const next = await refreshMercadoLivreToken(
        account.refreshToken,
        await this.credentials.mercadoLivreApp(organizationId),
      );
      await this.database.db
        .update(marketplaceAccounts)
        .set({
          accessToken: next.accessToken,
          refreshToken: next.refreshToken,
          expiresAt: next.expiresAt,
          updatedAt: new Date(),
        })
        .where(eq(marketplaceAccounts.id, account.id));
      return next.accessToken;
    } catch {
      return account.accessToken;
    }
  }

  private async discover(query: string): Promise<{ domainName: string; category: CategoryNode } | null> {
    const payload = await publicJson(
      `/sites/MLB/domain_discovery/search?limit=1&q=${encodeURIComponent(query)}`,
    );
    const first = Array.isArray(payload) ? payload[0] : null;
    if (!first || typeof first !== 'object') return null;
    const row = first as Record<string, unknown>;
    const categoryId = typeof row.category_id === 'string' ? row.category_id : '';
    const domainName = typeof row.domain_name === 'string' ? row.domain_name : '';
    if (!MLB_CATEGORY.test(categoryId)) return null;
    const category = await this.category(categoryId);
    if (!category) return null;
    if (!category.children.length) {
      const parentId = category.pathIds.at(-2);
      if (parentId) {
        const parent = await this.category(parentId);
        if (parent) category.children = parent.children;
      }
    }
    return { domainName: domainName || category.name, category };
  }

  private async category(id: string): Promise<(CategoryNode & { pathIds: string[] }) | null> {
    if (!MLB_CATEGORY.test(id)) return null;
    const payload = await publicJson(`/categories/${id}`);
    if (!payload || Array.isArray(payload)) return null;
    const path = Array.isArray(payload.path_from_root) ? payload.path_from_root : [];
    const children = Array.isArray(payload.children_categories) ? payload.children_categories : [];
    return {
      id,
      name: typeof payload.name === 'string' ? payload.name : id,
      listingCount: typeof payload.total_items_in_this_category === 'number' ? payload.total_items_in_this_category : 0,
      path: path
        .map((item) => (item && typeof item === 'object' && typeof (item as { name?: unknown }).name === 'string' ? (item as { name: string }).name : ''))
        .filter(Boolean),
      pathIds: path
        .map((item) => (item && typeof item === 'object' && typeof (item as { id?: unknown }).id === 'string' ? (item as { id: string }).id : ''))
        .filter((item) => MLB_CATEGORY.test(item)),
      children: children
        .map((item) => {
          if (!item || typeof item !== 'object') return null;
          const row = item as Record<string, unknown>;
          if (typeof row.id !== 'string' || !MLB_CATEGORY.test(row.id) || typeof row.name !== 'string') return null;
          return {
            id: row.id,
            name: row.name,
            listingCount: typeof row.total_items_in_this_category === 'number' ? row.total_items_in_this_category : 0,
          };
        })
        .filter((item): item is { id: string; name: string; listingCount: number } => item != null),
    };
  }

  private async suggest(query: string): Promise<string[]> {
    const response = await fetch(
      `https://http2.mlstatic.com/resources/sites/MLB/autosuggest?limit=8&api_version=2&q=${encodeURIComponent(query)}`,
      { headers: { Accept: 'application/json' }, signal: marketplaceSignal() },
    );
    if (!response.ok) return [];
    const payload = await readJson(response);
    const rows = Array.isArray(payload.suggested_queries) ? payload.suggested_queries : [];
    return rows
      .map((item) => (item && typeof item === 'object' && typeof (item as { q?: unknown }).q === 'string' ? (item as { q: string }).q : ''))
      .filter((item) => item && item.toLocaleLowerCase('pt-BR') !== query.toLocaleLowerCase('pt-BR'))
      .slice(0, 8);
  }

  private async search(token: string, query: string): Promise<{ listings: ObservedListing[]; total: number | null }> {
    const response = await fetch(
      `https://api.mercadolibre.com/sites/MLB/search?limit=50&q=${encodeURIComponent(query)}`,
      {
        headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
        signal: marketplaceSignal(),
      },
    );
    const payload = await readJson(response);
    if (!response.ok) {
      throw new DomainError(
        `Mercado Livre recusou a busca de anúncios: ${remoteMessage(payload, `resposta ${response.status}`)}`,
      );
    }
    const results = Array.isArray(payload.results) ? payload.results : [];
    const paging = payload.paging;
    const total =
      paging && typeof paging === 'object' && typeof (paging as { total?: unknown }).total === 'number'
        ? (paging as { total: number }).total
        : null;
    return {
      total,
      listings: results
        .map((item) => readListing(item))
        .filter((item): item is ObservedListing => item != null),
    };
  }
}

async function publicJson(path: string): Promise<Record<string, unknown> | unknown[] | null> {
  const response = await fetch(`https://api.mercadolibre.com${path}`, {
    headers: { Accept: 'application/json' },
    signal: marketplaceSignal(),
  });
  if (!response.ok) return null;
  const text = await response.text();
  if (!text) return null;
  const parsed: unknown = JSON.parse(text);
  if (Array.isArray(parsed)) return parsed;
  if (parsed && typeof parsed === 'object') return parsed as Record<string, unknown>;
  return null;
}

function readListing(value: unknown): ObservedListing | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  if (typeof row.id !== 'string' || typeof row.title !== 'string' || typeof row.permalink !== 'string') return null;
  const price = typeof row.price === 'number' || typeof row.price === 'string' ? String(row.price) : '';
  if (!/^\d+(\.\d+)?$/.test(price)) return null;
  const seller = row.seller && typeof row.seller === 'object' ? (row.seller as Record<string, unknown>) : {};
  const shipping = row.shipping && typeof row.shipping === 'object' ? (row.shipping as Record<string, unknown>) : {};
  const condition = row.condition === 'new' ? 'NEW' : row.condition === 'used' ? 'USED' : 'UNKNOWN';
  return {
    id: row.id,
    title: row.title.slice(0, 180),
    permalink: row.permalink,
    thumbnail: typeof row.thumbnail === 'string' ? row.thumbnail : null,
    price,
    soldQuantity: typeof row.sold_quantity === 'number' ? row.sold_quantity : null,
    sellerName: typeof seller.nickname === 'string' ? seller.nickname : 'Vendedor sem nome',
    freeShipping: shipping.free_shipping === true,
    condition,
  };
}
