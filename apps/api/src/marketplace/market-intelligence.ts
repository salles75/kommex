import type {
  MarketCategorySlice,
  MarketCompetitorInsight,
  MarketIntelligenceReport,
  MarketListingInsight,
  MarketListingReference,
  MarketOpportunity,
  MarketProfitSide,
} from '@kommex/contracts';
import Decimal from 'decimal.js';

import { money, toDecimal } from '../common/numeric';
import { mercadoLivrePublishedFee } from './channel-fees';

export interface ObservedListing {
  id: string;
  title: string;
  permalink: string;
  thumbnail: string | null;
  price: string;
  soldQuantity: number | null;
  sellerName: string;
  freeShipping: boolean;
  condition: 'NEW' | 'USED' | 'UNKNOWN';
}

export interface CategoryNode {
  id: string;
  name: string;
  listingCount: number;
  path: string[];
  children: Array<{ id: string; name: string; listingCount: number }>;
}

const SOURCE =
  'A quantidade de anúncios da categoria vem da API pública de categorias do Mercado Livre. Menor, média e maior saem dos preços da amostra da pesquisa. Quando o anúncio publica quantos vendeu, a média pesa o preço por essa quantidade. Sem essa quantidade, a média é a dos preços anunciados. Preço, vendedor e quantidade vendida só aparecem quando a conta da loja está conectada, porque a busca de anúncios passou a exigir autorização. O link colado é lido na página pública do anúncio. A tarifa usa a tabela publicada no Kommex: Clássico 14% e Premium 19%, sem o custo fixo de peso e sem o frete que o vendedor paga. Venda exata, faturamento e estoque de concorrente não são públicos.';

export function analyzeMarket(input: {
  query: string;
  connected: boolean;
  limitation: string | null;
  discovery: { domainName: string; category: CategoryNode } | null;
  suggestions: string[];
  listings: ObservedListing[];
  totalResults: number | null;
  price: string | null;
  cost: string | null;
  reference?: MarketListingReference | null;
}): MarketIntelligenceReport {
  const prices = input.listings.map((listing) => toDecimal(listing.price));
  const priceMin = prices.length ? money(Decimal.min(...prices)) : null;
  const priceMax = prices.length ? money(Decimal.max(...prices)) : null;
  const priceMedian = median(prices);
  const weighted = input.listings.filter((listing) => listing.soldQuantity != null && listing.soldQuantity > 0);
  const priceAverage = weighted.length ? weightedAverage(weighted) : prices.length ? average(prices) : null;
  const priceAverageBasis = priceAverage == null ? null : weighted.length ? 'published_sales' : 'asking';
  const sellers = new Set(input.listings.map((listing) => listing.sellerName)).size;
  const soldValues = input.listings
    .map((listing) => listing.soldQuantity)
    .filter((value): value is number => value != null);
  const soldObserved = soldValues.length ? soldValues.reduce((sum, value) => sum + value, 0) : null;
  const freeShipping = input.listings.filter((listing) => listing.freeShipping).length;
  const resolvedPrice = input.price ?? priceMedian?.toFixed(2) ?? null;
  const siblings = siblingSlices(input.discovery?.category ?? null);
  const listings = input.listings
    .map((listing) => toInsight(listing, input.cost))
    .sort((left, right) => (right.soldQuantity ?? -1) - (left.soldQuantity ?? -1));

  return {
    query: input.query,
    connected: input.connected,
    limitation: input.limitation,
    source: SOURCE,
    discovery: input.discovery
      ? {
          domainName: input.discovery.domainName,
          categoryId: input.discovery.category.id,
          categoryName: input.discovery.category.name,
          path: input.discovery.category.path,
          listingCount: input.discovery.category.listingCount,
        }
      : null,
    suggestions: input.suggestions,
    siblings,
    reference: compareListing(input.reference ?? null, input.price),
    summary: {
      sampleSize: input.listings.length,
      totalResults: input.totalResults,
      sellers: input.listings.length ? sellers : null,
      soldObserved,
      soldPublished: soldValues.length > 0,
      priceMin: priceMin?.toFixed(2) ?? null,
      priceAverage: priceAverage?.toFixed(2) ?? null,
      priceAverageBasis,
      priceMedian: priceMedian?.toFixed(2) ?? null,
      priceMax: priceMax?.toFixed(2) ?? null,
      freeShippingShare: input.listings.length
        ? new Decimal(freeShipping).div(input.listings.length).mul(100).toFixed(1)
        : null,
    },
    bestSellers: soldValues.length ? listings.filter((listing) => listing.soldQuantity != null).slice(0, 8) : [],
    competitors: competitors(listings),
    opportunities: opportunities({
      listings,
      priceMedian,
      discovery: input.discovery,
      siblings,
      cost: input.cost,
    }),
    profitability: {
      position: resolvedPrice && prices.length ? pricePosition(toDecimal(resolvedPrice), prices) : null,
      notice: profitabilityNotice(input.cost, resolvedPrice, input.connected, input.listings.length > 0),
      classic: resolvedPrice ? profitSide(resolvedPrice, input.cost, 'gold_special') : null,
      premium: resolvedPrice ? profitSide(resolvedPrice, input.cost, 'gold_pro') : null,
    },
    listings: listings.slice(0, 20),
  };
}

export function profitSide(
  priceInput: string,
  costInput: string | null,
  listingType: 'gold_special' | 'gold_pro',
): MarketProfitSide {
  const quote = mercadoLivrePublishedFee(priceInput, listingType);
  const price = toDecimal(quote.price);
  const receives = toDecimal(quote.receives ?? quote.price);
  const cost = costInput == null ? null : money(toDecimal(costInput.replace(',', '.')));
  const profit = cost == null ? null : money(receives.minus(cost));
  const margin = profit == null || price.isZero() ? null : profit.div(price).mul(100);
  return {
    listingType,
    label: listingType === 'gold_pro' ? 'Premium' : 'Clássico',
    price: quote.price,
    feePercent: quote.percent,
    feeAmount: quote.feeAmount ?? '0.00',
    receives: receives.toFixed(2),
    cost: cost?.toFixed(2) ?? null,
    profit: profit?.toFixed(2) ?? null,
    marginPercent: margin?.toFixed(2) ?? null,
    belowCost: profit?.isNegative() ?? false,
  };
}

export function categoryOpportunity(category: CategoryNode, siblings: MarketCategorySlice[]): {
  score: number;
  reason: string;
} {
  const parentTotal = siblings.reduce((sum, sibling) => sum + sibling.listingCount, 0);
  const share = parentTotal > 0 ? category.listingCount / parentTotal : 1;
  const crowded = category.listingCount >= 30_000 ? 25 : category.listingCount >= 8_000 ? 45 : category.listingCount >= 800 ? 70 : category.listingCount >= 80 ? 55 : 35;
  const relative = share <= 0.08 ? 25 : share <= 0.2 ? 15 : share <= 0.4 ? 5 : 0;
  const score = Math.max(0, Math.min(100, crowded + relative));
  const size =
    category.listingCount < 80
      ? `A categoria ${category.name} tem só ${category.listingCount.toLocaleString('pt-BR')} anúncios. O nicho é pequeno: pode ser pouco procurado ou a busca caiu numa categoria estreita demais.`
      : category.listingCount < 800
        ? `${category.name} tem ${category.listingCount.toLocaleString('pt-BR')} anúncios. A vitrine é curta o bastante para um produto bem descrito aparecer.`
        : category.listingCount < 8_000
          ? `${category.name} tem ${category.listingCount.toLocaleString('pt-BR')} anúncios. Há demanda de catálogo e ainda dá para disputar com preço, foto e prazo.`
          : `${category.name} tem ${category.listingCount.toLocaleString('pt-BR')} anúncios. A categoria está cheia: entrar só vale se o custo deixar margem depois da tarifa.`;
  const neighbor =
    siblings.length > 1
      ? ` Ela representa ${new Decimal(share).mul(100).toFixed(1)}% dos anúncios das categorias vizinhas.`
      : '';
  return { score, reason: `${size}${neighbor}` };
}

function compareListing(
  reference: MarketListingReference | null,
  yourPrice: string | null,
): MarketListingReference | null {
  if (!reference) return null;
  const yours = yourPrice == null ? null : money(toDecimal(yourPrice.replace(',', '.'))).toFixed(2);
  if (!reference.price || yours == null) {
    return { ...reference, yourPrice: yours, difference: null, compared: null };
  }
  const delta = toDecimal(yours).minus(toDecimal(reference.price));
  const compared = delta.isZero() ? 'equal' : delta.isNegative() ? 'below' : 'above';
  return { ...reference, yourPrice: yours, difference: money(delta.abs()).toFixed(2), compared };
}

function siblingSlices(category: CategoryNode | null): MarketCategorySlice[] {
  if (!category) return [];
  const rows = category.children.length
    ? category.children
    : [{ id: category.id, name: category.name, listingCount: category.listingCount }];
  const total = rows.reduce((sum, row) => sum + row.listingCount, 0);
  return rows
    .slice()
    .sort((left, right) => right.listingCount - left.listingCount)
    .slice(0, 8)
    .map((row) => ({
      id: row.id,
      name: row.name,
      listingCount: row.listingCount,
      sharePercent: total > 0 ? new Decimal(row.listingCount).div(total).mul(100).toFixed(1) : '0.0',
    }));
}

function toInsight(listing: ObservedListing, cost: string | null): MarketListingInsight {
  const side = profitSide(listing.price, cost, 'gold_special');
  return {
    id: listing.id,
    title: listing.title,
    permalink: listing.permalink,
    thumbnail: listing.thumbnail,
    price: side.price,
    soldQuantity: listing.soldQuantity,
    sellerName: listing.sellerName,
    freeShipping: listing.freeShipping,
    condition: listing.condition,
    feeAmount: side.feeAmount,
    receives: side.receives,
    profit: side.profit,
    marginPercent: side.marginPercent,
  };
}

function competitors(listings: MarketListingInsight[]): MarketCompetitorInsight[] {
  const groups = new Map<string, MarketListingInsight[]>();
  for (const listing of listings) {
    const name = listing.sellerName || 'Vendedor sem nome';
    groups.set(name, [...(groups.get(name) ?? []), listing]);
  }
  return [...groups.entries()]
    .map(([sellerName, rows]) => {
      const prices = rows.map((row) => toDecimal(row.price));
      const sold = rows.map((row) => row.soldQuantity).filter((value): value is number => value != null);
      return {
        sellerName,
        listings: rows.length,
        soldObserved: sold.length ? sold.reduce((sum, value) => sum + value, 0) : null,
        priceMin: money(Decimal.min(...prices)).toFixed(2),
        priceMax: money(Decimal.max(...prices)).toFixed(2),
      };
    })
    .sort((left, right) => right.listings - left.listings || (right.soldObserved ?? 0) - (left.soldObserved ?? 0))
    .slice(0, 8);
}

function opportunities(input: {
  listings: MarketListingInsight[];
  priceMedian: Decimal | null;
  discovery: { domainName: string; category: CategoryNode } | null;
  siblings: MarketCategorySlice[];
  cost: string | null;
}): MarketOpportunity[] {
  const found: MarketOpportunity[] = [];
  if (input.discovery) {
    const category = categoryOpportunity(input.discovery.category, input.siblings);
    found.push({
      title: input.discovery.category.name,
      reason: category.reason,
      score: category.score,
      listingId: null,
      permalink: null,
    });
  }
  const sold = input.listings
    .map((listing) => listing.soldQuantity)
    .filter((value): value is number => value != null)
    .sort((left, right) => left - right);
  const soldCut = sold.length ? sold[Math.floor(sold.length / 2)]! : null;
  for (const listing of input.listings) {
    const reasons: string[] = [];
    if (soldCut != null && listing.soldQuantity != null && listing.soldQuantity >= soldCut && soldCut > 0) {
      reasons.push(`o anúncio publica ${listing.soldQuantity.toLocaleString('pt-BR')} vendas, na metade de cima da amostra`);
    }
    if (input.priceMedian && toDecimal(listing.price).lessThanOrEqualTo(input.priceMedian)) {
      reasons.push('o preço está até a mediana da amostra');
    }
    if (listing.marginPercent != null && toDecimal(listing.marginPercent).greaterThanOrEqualTo(15)) {
      reasons.push(`no seu custo, a margem estimada no Clássico é ${listing.marginPercent}%`);
    }
    if (reasons.length < 2) continue;
    const score = Math.min(100, 40 + reasons.length * 15 + Math.min(20, Math.round((listing.soldQuantity ?? 0) / 50)));
    found.push({
      title: listing.title,
      reason: `${reasons.join('; ')}. Isso não é a venda real do concorrente: é o que o anúncio deixa visível, comparado com o seu custo.`,
      score,
      listingId: listing.id,
      permalink: listing.permalink,
    });
  }
  return found.sort((left, right) => right.score - left.score).slice(0, 8);
}

function pricePosition(price: Decimal, prices: Decimal[]): string {
  const cheaperThan = prices.filter((item) => price.lessThan(item)).length;
  const percent = Math.round((cheaperThan / prices.length) * 100);
  return `O preço usado na conta fica mais barato que ${percent}% dos anúncios observados nesta busca.`;
}

function profitabilityNotice(
  cost: string | null,
  price: string | null,
  connected: boolean,
  hasListings: boolean,
): string {
  if (!price) {
    return 'Informe o preço que você pretende anunciar, ou conecte o Mercado Livre para usar a mediana dos anúncios encontrados.';
  }
  if (!cost) {
    return 'A tarifa já está calculada. Informe o custo do produto para ver lucro e margem. O frete pago pelo vendedor não entra nesta conta.';
  }
  if (!connected || !hasListings) {
    return 'Lucro e margem usam o seu preço, o seu custo e a tarifa publicada. Sem a amostra de anúncios, ainda não dá para dizer onde esse preço fica na vitrine.';
  }
  return 'O lucro desconta a tarifa publicada do preço e depois o custo que você informou. Frete, imposto e publicidade ficam de fora.';
}

function average(values: Decimal[]): Decimal {
  const sum = values.reduce((total, value) => total.plus(value), new Decimal(0));
  return money(sum.div(values.length));
}

function weightedAverage(listings: ObservedListing[]): Decimal {
  const sold = listings.reduce((total, listing) => total + (listing.soldQuantity ?? 0), 0);
  const amount = listings.reduce(
    (total, listing) => total.plus(toDecimal(listing.price).mul(listing.soldQuantity ?? 0)),
    new Decimal(0),
  );
  return money(amount.div(sold));
}

function median(values: Decimal[]): Decimal | null {
  if (!values.length) return null;
  const sorted = [...values].sort((left, right) => left.comparedTo(right));
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return money(sorted[middle]!);
  return money(sorted[middle - 1]!.plus(sorted[middle]!).div(2));
}
