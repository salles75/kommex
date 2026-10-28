import { HttpStatus, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import {
  ConnectMarketplaceRequest,
  MarketplaceAccountView,
  MarketplaceAppView,
  MarketplaceAttributeResult,
  MarketplaceChannel,
  MarketplaceFeeQuery,
  MarketplaceFeeQuote,
  MarketplaceListingView,
  MarketplaceLogisticOption,
  MarketplaceOverview,
  PublishListingRequest,
  SaveMarketplaceAppRequest,
  UpdateListingRequest,
  marketplaceChannelSchema,
} from '@kommex/contracts';
import { and, asc, eq, lte, sql } from 'drizzle-orm';
import { createSecretKey } from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';
import { z } from 'zod';

import { AuditService } from '../audit/audit.module';
import { DomainError, domainProblem } from '../common/http';
import { toDecimal } from '../common/numeric';
import { environment } from '../config/environment';
import { DatabaseService } from '../database/database.service';
import {
  auditEvents,
  marketplaceAccounts,
  marketplaceApps,
  marketplaceListings,
  marketplaceStockOutbox,
  products,
  stockBalances,
} from '../database/schema';
import { AuthenticatedUser } from '../identity/identity.module';
import {
  createMercadoLivreItem,
  exchangeMercadoLivreCode,
  mercadoLivreAppFromEnvironment,
  mercadoLivreAuthUrl,
  mercadoLivreCategoryFields,
  mercadoLivreListingPrices,
  refreshMercadoLivreToken,
  updateMercadoLivreItem,
  updateMercadoLivreStatus,
  updateMercadoLivreStock,
  writeMercadoLivreDescription,
  type MercadoLivreApp,
  type RemoteListing,
} from './mercado-livre';
import { applyChannelProfit } from '../pricing/profit';
import { emptyFee, mercadoLivreFeeFromPayload, mercadoLivrePublishedFee, shopeePublishedFee } from './channel-fees';
import {
  amazonAuthUrl,
  createAmazonListing,
  exchangeAmazonCode,
  refreshAmazonToken,
  updateAmazonListing,
  updateAmazonStock,
  type AmazonListingInput,
} from './amazon';
import { mediaId } from './marketplace-image';
import { MarketplaceMedia } from './marketplace-media';
import { MarketplaceCredentials } from './marketplace.credentials';
import { sealSecret } from './marketplace-secret';
import {
  marketplaceDescription,
  marketplacePrice,
  marketplaceTitle,
  marketplaceUnits,
  packageCentimeters,
  shopeeCategoryId,
  shopeeWeightKg,
} from './marketplace-rules';
import {
  createShopeeItem,
  exchangeShopeeCode,
  listShopeeLogistics,
  refreshShopeeToken,
  shopeeAppFromEnvironment,
  shopeeAuthUrl,
  shopeeCategoryFields,
  unlistShopeeItem,
  updateShopeeItem,
  updateShopeePrice,
  updateShopeeStock,
  type ShopeeApp,
  type ShopeeItemInput,
} from './shopee';

type Account = typeof marketplaceAccounts.$inferSelect;
type Listing = typeof marketplaceListings.$inferSelect;
type ProductRow = typeof products.$inferSelect;

const stateSchema = z.object({
  sub: z.string().uuid(),
  org: z.string().uuid(),
  channel: marketplaceChannelSchema,
  purpose: z.literal('marketplace-oauth'),
});

@Injectable()
export class MarketplaceService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MarketplaceService.name);
  private readonly key = createSecretKey(Buffer.from(environment().APP_JWT_SECRET, 'utf8'));
  private timer: NodeJS.Timeout | undefined;
  private flushing = false;

  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
    private readonly credentials: MarketplaceCredentials,
    private readonly media: MarketplaceMedia,
  ) {}

  onModuleInit(): void {
    if (process.env.NODE_ENV === 'test') return;
    void this.flushOutbox();
    this.timer = setInterval(() => void this.flushOutbox(), 20_000);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async overview(organizationId: string): Promise<MarketplaceOverview> {
    const accounts = await this.database.db
      .select()
      .from(marketplaceAccounts)
      .where(eq(marketplaceAccounts.organizationId, organizationId));
    const productRows = await this.database.db
      .select({
        id: products.id,
        sku: products.sku,
        name: products.name,
        description: products.description,
        price: products.price,
        grossWeight: products.grossWeight,
        brand: products.brand,
        barcode: products.barcode,
        dimensionsLength: products.dimensionsLength,
        dimensionsWidth: products.dimensionsWidth,
        dimensionsHeight: products.dimensionsHeight,
        available: sql<string>`coalesce((
          select sum(quantity - reserved_quantity)
          from stock_balances
          where organization_id = ${organizationId}
            and product_id = ${products.id}
        ), 0)::text`,
      })
      .from(products)
      .where(
        and(
          eq(products.organizationId, organizationId),
          eq(products.kind, 'PRODUCT'),
          eq(products.trackStock, true),
        ),
      )
      .orderBy(asc(products.name));
    const listingRows = await this.database.db
      .select({
        listing: marketplaceListings,
        channel: marketplaceAccounts.channel,
      })
      .from(marketplaceListings)
      .innerJoin(
        marketplaceAccounts,
        and(
          eq(marketplaceAccounts.organizationId, marketplaceListings.organizationId),
          eq(marketplaceAccounts.id, marketplaceListings.accountId),
        ),
      )
      .where(eq(marketplaceListings.organizationId, organizationId));
    const listingsByProduct = new Map<string, MarketplaceListingView[]>();
    for (const row of listingRows) {
      const view = this.listingView(row.listing, row.channel);
      const current = listingsByProduct.get(row.listing.productId) ?? [];
      current.push(view);
      listingsByProduct.set(row.listing.productId, current);
    }
    const savedApps = await this.database.db
      .select({ channel: marketplaceApps.channel })
      .from(marketplaceApps)
      .where(eq(marketplaceApps.organizationId, organizationId));
    const saved = new Set(savedApps.map((app) => app.channel));
    return {
      channels: marketplaceChannelSchema.options.map((channel) => ({
        channel,
        configured:
          saved.has(channel) ||
          (channel === 'MERCADO_LIVRE'
            ? mercadoLivreAppFromEnvironment() != null
            : channel === 'SHOPEE'
              ? shopeeAppFromEnvironment() != null
              : false),
        account: this.accountView(accounts.find((account) => account.channel === channel) ?? null),
      })),
      products: productRows.map((product) => ({
        id: product.id,
        sku: product.sku,
        name: product.name,
        description: product.description,
        price: product.price,
        grossWeight: product.grossWeight,
        brand: product.brand,
        barcode: product.barcode,
        dimensionsLength: product.dimensionsLength,
        dimensionsWidth: product.dimensionsWidth,
        dimensionsHeight: product.dimensionsHeight,
        availableQuantity: marketplaceUnits(product.available ?? 0),
        listings: listingsByProduct.get(product.id) ?? [],
      })),
    };
  }

  async apps(organizationId: string): Promise<MarketplaceAppView[]> {
    const rows = await this.database.db
      .select()
      .from(marketplaceApps)
      .where(eq(marketplaceApps.organizationId, organizationId));
    return marketplaceChannelSchema.options.map((channel) => {
      const row = rows.find((item) => item.channel === channel);
      return {
        channel,
        clientId: row?.clientId ?? null,
        secretSet: Boolean(row),
        redirectUri: row?.redirectUri ?? null,
        apiHost: row?.apiHost ?? null,
      };
    });
  }

  async saveApp(principal: AuthenticatedUser, input: SaveMarketplaceAppRequest): Promise<MarketplaceAppView[]> {
    const [existing] = await this.database.db
      .select()
      .from(marketplaceApps)
      .where(
        and(
          eq(marketplaceApps.organizationId, principal.organizationId),
          eq(marketplaceApps.channel, input.channel),
        ),
      )
      .limit(1);
    if (!existing && !input.clientSecret) {
      throw domainProblem(
        'MARKETPLACE_NOT_CONFIGURED',
        'Informe a chave secreta do aplicativo.',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
    const clientSecret = input.clientSecret ? sealSecret(input.clientSecret) : existing!.clientSecret;
    await this.database.db
      .insert(marketplaceApps)
      .values({
        organizationId: principal.organizationId,
        channel: input.channel,
        clientId: input.clientId,
        clientSecret,
        redirectUri: input.redirectUri,
        apiHost: input.channel === 'MERCADO_LIVRE' ? null : input.apiHost ?? null,
      })
      .onConflictDoUpdate({
        target: [marketplaceApps.organizationId, marketplaceApps.channel],
        set: {
          clientId: input.clientId,
          clientSecret,
          redirectUri: input.redirectUri,
          apiHost: input.channel === 'MERCADO_LIVRE' ? null : input.apiHost ?? null,
          updatedAt: new Date(),
        },
      });
    await this.database.db.insert(auditEvents).values(
      this.audit.event({
        organizationId: principal.organizationId,
        actorUserId: principal.userId,
        action: 'marketplace.app_saved',
        entityType: 'marketplace_app',
        payload: { channel: input.channel },
      }),
    );
    return this.apps(principal.organizationId);
  }

  async attributes(
    organizationId: string,
    channel: MarketplaceChannel,
    categoryId: string,
  ): Promise<MarketplaceAttributeResult> {
    if (channel === 'MERCADO_LIVRE') {
      try {
        const fields = await mercadoLivreCategoryFields(categoryId);
        return {
          fields,
          notice:
            fields.length === 0
              ? 'Esta categoria do Mercado Livre não trouxe atributos obrigatórios além dos campos acima.'
              : null,
        };
      } catch (error) {
        const message = error instanceof DomainError ? error.message : 'Não foi possível consultar a categoria.';
        return { fields: [], notice: message };
      }
    }
    if (channel === 'AMAZON') {
      return {
        fields: [],
        notice: 'Os campos obrigatórios, recomendados e opcionais da Amazon estão no formulário do anúncio.',
      };
    }
    const [account] = await this.database.db
      .select()
      .from(marketplaceAccounts)
      .where(
        and(
          eq(marketplaceAccounts.organizationId, organizationId),
          eq(marketplaceAccounts.channel, 'SHOPEE'),
          eq(marketplaceAccounts.active, true),
        ),
      )
      .limit(1);
    if (!account?.accessToken) {
      return {
        fields: [],
        notice: 'Conecte a loja da Shopee para carregar os atributos obrigatórios da categoria.',
      };
    }
    try {
      const fresh = await this.freshAccount(account);
      const fields = await shopeeCategoryFields(
        await this.credentials.shopeeApp(organizationId),
        fresh.accessToken,
        fresh.externalSellerId,
        shopeeCategoryId(categoryId),
      );
      return {
        fields,
        notice:
          fields.length === 0
            ? 'A Shopee não devolveu atributos obrigatórios para esta categoria. Os campos acima já cobrem o anúncio.'
            : null,
      };
    } catch (error) {
      const message = error instanceof DomainError ? error.message : 'Não foi possível consultar os atributos da Shopee.';
      return { fields: [], notice: message };
    }
  }

  async fees(organizationId: string, query: MarketplaceFeeQuery): Promise<MarketplaceFeeQuote> {
    const price = query.price.replace(',', '.');
    const finish = async (quote: MarketplaceFeeQuote): Promise<MarketplaceFeeQuote> => ({
      ...quote,
      ...applyChannelProfit(quote.receives, await this.productCost(organizationId, query.productId)),
    });
    if (query.channel === 'SHOPEE') return finish(shopeePublishedFee(price));
    if (query.channel === 'AMAZON') {
      return finish(
        emptyFee(
          'AMAZON',
          price,
          'A tarifa da Amazon depende da categoria no Seller Central. O Kommex não estima esse percentual.',
        ),
      );
    }
    const listingType = query.listingType ?? 'gold_special';
    const published = () => mercadoLivrePublishedFee(price, listingType);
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
    const token = account?.accessToken ? (await this.freshAccount(account)).accessToken : null;
    if (!token) return finish(published());
    try {
      const payload = await mercadoLivreListingPrices({
        token,
        price,
        categoryId: query.categoryId,
        listingType,
        shippingMode: query.shippingMode,
        logisticType: query.logisticType,
      });
      const quote = mercadoLivreFeeFromPayload(payload, price, listingType);
      if (!quote) return finish(published());
      if (!query.categoryId) {
        quote.notice = 'Informe a categoria para a tarifa desta seção. Sem ela, a consulta usa só o preço e o tipo de anúncio.';
      }
      return finish(quote);
    } catch {
      const estimate = published();
      estimate.notice = 'A consulta ao Mercado Livre falhou. O valor abaixo usa o percentual publicado para este tipo de anúncio.';
      return finish(estimate);
    }
  }

  private async productCost(organizationId: string, productId?: string): Promise<string | null> {
    if (!productId) return null;
    const [row] = await this.database.db
      .select({ costPrice: products.costPrice })
      .from(products)
      .where(and(eq(products.organizationId, organizationId), eq(products.id, productId)))
      .limit(1);
    return row?.costPrice ?? null;
  }

  async logistics(organizationId: string): Promise<MarketplaceLogisticOption[]> {
    const [account] = await this.database.db
      .select()
      .from(marketplaceAccounts)
      .where(
        and(
          eq(marketplaceAccounts.organizationId, organizationId),
          eq(marketplaceAccounts.channel, 'SHOPEE'),
          eq(marketplaceAccounts.active, true),
        ),
      )
      .limit(1);
    if (!account?.accessToken) return [];
    try {
      const fresh = await this.freshAccount(account);
      return await listShopeeLogistics(await this.credentials.shopeeApp(organizationId), fresh.accessToken, fresh.externalSellerId);
    } catch {
      return [];
    }
  }

  async start(principal: AuthenticatedUser, channel: MarketplaceChannel): Promise<{ url: string }> {
    const state = await new SignJWT({
      org: principal.organizationId,
      channel,
      purpose: 'marketplace-oauth',
    })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setSubject(principal.userId)
      .setIssuer(environment().APP_JWT_ISSUER)
      .setExpirationTime('15m')
      .sign(this.key);
    if (channel === 'MERCADO_LIVRE') {
      return { url: mercadoLivreAuthUrl(state, await this.credentials.mercadoLivreApp(principal.organizationId)) };
    }
    if (channel === 'AMAZON') {
      return { url: amazonAuthUrl(state, await this.credentials.amazonApp(principal.organizationId)) };
    }
    return { url: shopeeAuthUrl(state, await this.credentials.shopeeApp(principal.organizationId)) };
  }

  async connect(principal: AuthenticatedUser, input: ConnectMarketplaceRequest): Promise<MarketplaceOverview> {
    let state: z.infer<typeof stateSchema>;
    try {
      const verified = await jwtVerify(input.state, this.key, {
        issuer: environment().APP_JWT_ISSUER,
        algorithms: ['HS256'],
      });
      state = stateSchema.parse(verified.payload);
    } catch {
      throw domainProblem(
        'MARKETPLACE_STATE',
        'A autorização expirou. Conecte o marketplace de novo.',
        HttpStatus.CONFLICT,
      );
    }
    if (state.org !== principal.organizationId || state.sub !== principal.userId) {
      throw domainProblem(
        'MARKETPLACE_STATE',
        'A autorização não pertence a esta empresa.',
        HttpStatus.CONFLICT,
      );
    }
    const seller =
      state.channel === 'MERCADO_LIVRE'
        ? await exchangeMercadoLivreCode(input.code, await this.credentials.mercadoLivreApp(principal.organizationId))
        : state.channel === 'AMAZON'
          ? await exchangeAmazonCode(
              input.code,
              this.requireSeller(input.sellerId),
              await this.credentials.amazonApp(principal.organizationId),
            )
          : await exchangeShopeeCode(
              await this.credentials.shopeeApp(principal.organizationId),
              input.code,
              this.requireShop(input.shopId),
            );
    await this.database.db.transaction(async (tx) => {
      const [account] = await tx
        .insert(marketplaceAccounts)
        .values({
          organizationId: principal.organizationId,
          channel: state.channel,
          externalSellerId: seller.externalSellerId.slice(0, 80),
          sellerName: seller.sellerName?.slice(0, 160) ?? null,
          accessToken: seller.accessToken,
          refreshToken: seller.refreshToken,
          expiresAt: seller.expiresAt,
          active: true,
        })
        .onConflictDoUpdate({
          target: [marketplaceAccounts.organizationId, marketplaceAccounts.channel],
          set: {
            externalSellerId: seller.externalSellerId.slice(0, 80),
            sellerName: seller.sellerName?.slice(0, 160) ?? null,
            accessToken: seller.accessToken,
            refreshToken: seller.refreshToken,
            expiresAt: seller.expiresAt,
            active: true,
            updatedAt: new Date(),
          },
        })
        .returning();
      await tx.insert(auditEvents).values(
        this.audit.event({
          organizationId: principal.organizationId,
          actorUserId: principal.userId,
          action: 'marketplace.connected',
          entityType: 'marketplace_account',
          entityId: account?.id,
          payload: { channel: state.channel },
        }),
      );
    });
    return this.overview(principal.organizationId);
  }

  async disconnect(principal: AuthenticatedUser, accountId: string): Promise<MarketplaceOverview> {
    await this.database.db.transaction(async (tx) => {
      const [account] = await tx
        .update(marketplaceAccounts)
        .set({
          active: false,
          accessToken: '',
          refreshToken: '',
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(marketplaceAccounts.organizationId, principal.organizationId),
            eq(marketplaceAccounts.id, accountId),
          ),
        )
        .returning();
      if (!account) throw new NotFoundException('Marketplace account not found');
      await tx.insert(auditEvents).values(
        this.audit.event({
          organizationId: principal.organizationId,
          actorUserId: principal.userId,
          action: 'marketplace.disconnected',
          entityType: 'marketplace_account',
          entityId: account.id,
          payload: { channel: account.channel },
        }),
      );
    });
    return this.overview(principal.organizationId);
  }

  async publish(principal: AuthenticatedUser, input: PublishListingRequest): Promise<MarketplaceOverview> {
    const product = await this.requireProduct(principal.organizationId, input.productId);
    this.assertStockedProduct(product);
    this.assertForSale(product);
    const account = await this.freshAccount(await this.activeAccount(principal.organizationId, input.channel));
    const [existing] = await this.database.db
      .select({ id: marketplaceListings.id })
      .from(marketplaceListings)
      .where(
        and(
          eq(marketplaceListings.organizationId, principal.organizationId),
          eq(marketplaceListings.accountId, account.id),
          eq(marketplaceListings.productId, product.id),
        ),
      )
      .limit(1);
    if (existing) {
      throw domainProblem(
        'MARKETPLACE_LISTING',
        'Este produto já está anunciado neste canal.',
        HttpStatus.CONFLICT,
      );
    }
    const announcement = this.announcement(input.channel, input, product);
    const units = await this.availableUnits(principal.organizationId, product.id);
    const created = await this.createRemote(account, announcement, units);
    await this.database.db.transaction(async (tx) => {
      const [listing] = await tx
        .insert(marketplaceListings)
        .values({
          organizationId: principal.organizationId,
          accountId: account.id,
          productId: product.id,
          externalId: created.externalId,
          status: units > 0 ? 'ACTIVE' : 'PAUSED',
          lastError: created.lastError,
          syncedAt: created.lastError ? null : new Date(),
          sellerSku: product.sku,
          ...this.listingColumns(announcement),
        })
        .returning();
      await tx.insert(auditEvents).values(
        this.audit.event({
          organizationId: principal.organizationId,
          actorUserId: principal.userId,
          action: 'marketplace.published',
          entityType: 'marketplace_listing',
          entityId: listing?.id,
          payload: { channel: input.channel, productId: product.id },
        }),
      );
    });
    return this.overview(principal.organizationId);
  }

  async sync(principal: AuthenticatedUser, listingId: string): Promise<MarketplaceOverview> {
    const loaded = await this.loadListing(principal.organizationId, listingId);
    const account = await this.freshAccount(loaded.account);
    const product = await this.requireProduct(principal.organizationId, loaded.listing.productId);
    this.assertStockedProduct(product);
    const channel = this.asChannel(account.channel);
    const announcement = this.storedAnnouncement(loaded.listing, product, channel);
    const units = await this.availableUnits(principal.organizationId, product.id);
    const paused = !this.forSale(product) || loaded.listing.status === 'PAUSED';
    await this.pushContent(account, loaded.listing, announcement, units, paused);
    await this.finish(principal, loaded.listing.id, paused ? 'PAUSED' : 'ACTIVE', 'marketplace.synced');
    return this.overview(principal.organizationId);
  }

  async pause(principal: AuthenticatedUser, listingId: string): Promise<MarketplaceOverview> {
    await this.setStatus(principal, listingId, true);
    return this.overview(principal.organizationId);
  }

  async activate(principal: AuthenticatedUser, listingId: string): Promise<MarketplaceOverview> {
    const loaded = await this.loadListing(principal.organizationId, listingId);
    const product = await this.requireProduct(principal.organizationId, loaded.listing.productId);
    this.assertForSale(product);
    await this.setStatus(principal, listingId, false);
    return this.overview(principal.organizationId);
  }

  private async setStatus(principal: AuthenticatedUser, listingId: string, paused: boolean): Promise<void> {
    const loaded = await this.loadListing(principal.organizationId, listingId);
    const account = await this.freshAccount(loaded.account);
    if (account.channel === 'MERCADO_LIVRE') {
      await updateMercadoLivreStatus(account.accessToken, loaded.listing.externalId, paused);
    } else if (account.channel === 'AMAZON') {
      const units = paused ? 0 : await this.availableUnits(principal.organizationId, loaded.listing.productId);
      await updateAmazonStock(
        account.accessToken,
        account.externalSellerId,
        loaded.listing.externalId,
        loaded.listing.categoryId,
        units,
      );
    } else {
      await unlistShopeeItem(
        await this.credentials.shopeeApp(account.organizationId),
        account.accessToken,
        account.externalSellerId,
        loaded.listing.externalId,
        paused,
      );
    }
    await this.finish(principal, loaded.listing.id, paused ? 'PAUSED' : 'ACTIVE', paused ? 'marketplace.paused' : 'marketplace.activated');
  }

  private async finish(
    principal: AuthenticatedUser,
    listingId: string,
    status: 'ACTIVE' | 'PAUSED',
    action: string,
  ): Promise<void> {
    await this.database.db.transaction(async (tx) => {
      await tx
        .update(marketplaceListings)
        .set({ status, lastError: null, syncedAt: new Date(), updatedAt: new Date() })
        .where(
          and(
            eq(marketplaceListings.organizationId, principal.organizationId),
            eq(marketplaceListings.id, listingId),
          ),
        );
      await tx.insert(auditEvents).values(
        this.audit.event({
          organizationId: principal.organizationId,
          actorUserId: principal.userId,
          action,
          entityType: 'marketplace_listing',
          entityId: listingId,
        }),
      );
    });
  }

  private async flushOutbox(): Promise<void> {
    if (this.flushing) return;
    this.flushing = true;
    try {
      const due = await this.database.db
        .select()
        .from(marketplaceStockOutbox)
        .where(lte(marketplaceStockOutbox.queuedAt, new Date()))
        .orderBy(asc(marketplaceStockOutbox.queuedAt))
        .limit(20);
      for (const row of due) {
        await this.pushProductStock(row.organizationId, row.productId, row.queuedAt);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'falha desconhecida';
      this.logger.warn(`Fila de estoque dos marketplaces: ${message}`);
    } finally {
      this.flushing = false;
    }
  }

  private async pushProductStock(organizationId: string, productId: string, readAt: Date): Promise<void> {
    const rows = await this.listingsOf(organizationId, productId);
    if (rows.length === 0) {
      await this.database.db
        .delete(marketplaceStockOutbox)
        .where(
          and(
            eq(marketplaceStockOutbox.organizationId, organizationId),
            eq(marketplaceStockOutbox.productId, productId),
          ),
        );
      return;
    }
    const units = await this.availableUnits(organizationId, productId);
    let failed = false;
    for (const row of rows) {
      if (!row.account.active || !row.account.accessToken) {
        failed = true;
        await this.rememberError(organizationId, row.listing.id, 'A conta do marketplace está desconectada.');
        continue;
      }
      try {
        const account = await this.freshAccount(row.account);
        await this.pushStock(account, row.listing, units);
        await this.database.db
          .update(marketplaceListings)
          .set({ lastError: null, syncedAt: new Date(), updatedAt: new Date() })
          .where(
            and(
              eq(marketplaceListings.organizationId, organizationId),
              eq(marketplaceListings.id, row.listing.id),
            ),
          );
      } catch (error) {
        failed = true;
        const message =
          error instanceof DomainError ? error.message : 'Não foi possível atualizar o estoque no marketplace.';
        await this.rememberError(organizationId, row.listing.id, message);
        this.logger.warn(`Estoque do produto ${productId} não foi ao marketplace: ${message}`);
      }
    }
    if (failed) {
      await this.database.db
        .update(marketplaceStockOutbox)
        .set({ queuedAt: new Date(Date.now() + 120_000) })
        .where(
          and(
            eq(marketplaceStockOutbox.organizationId, organizationId),
            eq(marketplaceStockOutbox.productId, productId),
            lte(marketplaceStockOutbox.queuedAt, readAt),
          ),
        );
      return;
    }
    await this.database.db
      .delete(marketplaceStockOutbox)
      .where(
        and(
          eq(marketplaceStockOutbox.organizationId, organizationId),
          eq(marketplaceStockOutbox.productId, productId),
          lte(marketplaceStockOutbox.queuedAt, readAt),
        ),
      );
  }

  async update(
    principal: AuthenticatedUser,
    listingId: string,
    input: UpdateListingRequest,
  ): Promise<MarketplaceOverview> {
    const loaded = await this.loadListing(principal.organizationId, listingId);
    const product = await this.requireProduct(principal.organizationId, loaded.listing.productId);
    this.assertStockedProduct(product);
    const channel = this.asChannel(loaded.account.channel);
    const announcement = this.announcement(channel, input, product);
    const account = await this.freshAccount(loaded.account);
    const units = await this.availableUnits(principal.organizationId, product.id);
    const paused = !this.forSale(product) || loaded.listing.status === 'PAUSED';
    await this.pushContent(account, loaded.listing, announcement, units, paused);
    await this.database.db.transaction(async (tx) => {
      await tx
        .update(marketplaceListings)
        .set({
          ...this.listingColumns(announcement),
          sellerSku: product.sku,
          status: paused ? 'PAUSED' : 'ACTIVE',
          lastError: null,
          syncedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(marketplaceListings.organizationId, principal.organizationId),
            eq(marketplaceListings.id, listingId),
          ),
        );
      await tx.insert(auditEvents).values(
        this.audit.event({
          organizationId: principal.organizationId,
          actorUserId: principal.userId,
          action: 'marketplace.updated',
          entityType: 'marketplace_listing',
          entityId: listingId,
          payload: { channel },
        }),
      );
    });
    return this.overview(principal.organizationId);
  }

  private async createRemote(
    account: Account,
    announcement: Announcement,
    units: number,
  ): Promise<{ externalId: string; lastError: string | null }> {
    if (account.channel === 'MERCADO_LIVRE') {
      const externalId = await createMercadoLivreItem(
        account.accessToken,
        await this.remoteListing(account.organizationId, announcement, units, units === 0),
      );
      try {
        await writeMercadoLivreDescription(account.accessToken, externalId, announcement.description);
        return { externalId, lastError: null };
      } catch (error) {
        const message = error instanceof DomainError ? error.message : 'A descrição não foi gravada.';
        return { externalId, lastError: message };
      }
    }
    if (account.channel === 'AMAZON') {
      const externalId = await createAmazonListing(
        account.accessToken,
        account.externalSellerId,
        this.amazonInput(announcement, units),
      );
      return { externalId, lastError: null };
    }
    const app = await this.credentials.shopeeApp(account.organizationId);
    const externalId = await createShopeeItem(
      app,
      account.accessToken,
      account.externalSellerId,
      await this.shopeeInput(account.organizationId, announcement, units),
    );
    if (units > 0) return { externalId, lastError: null };
    try {
      await unlistShopeeItem(app, account.accessToken, account.externalSellerId, externalId, true);
      return { externalId, lastError: null };
    } catch (error) {
      const message = error instanceof DomainError ? error.message : 'O anúncio ficou ativo com estoque zero.';
      return { externalId, lastError: message };
    }
  }

  private async pushContent(
    account: Account,
    listing: Listing,
    announcement: Announcement,
    units: number,
    paused: boolean,
  ): Promise<void> {
    if (account.channel === 'MERCADO_LIVRE') {
      await updateMercadoLivreItem(
        account.accessToken,
        listing.externalId,
        await this.remoteListing(account.organizationId, announcement, units, paused),
      );
      await writeMercadoLivreDescription(account.accessToken, listing.externalId, announcement.description);
      return;
    }
    if (account.channel === 'AMAZON') {
      await updateAmazonListing(
        account.accessToken,
        account.externalSellerId,
        this.amazonInput(announcement, paused ? 0 : units),
      );
      return;
    }
    const app = await this.credentials.shopeeApp(account.organizationId);
    const input = await this.shopeeInput(account.organizationId, announcement, units);
    await updateShopeeItem(app, account.accessToken, account.externalSellerId, listing.externalId, input);
    await updateShopeePrice(app, account.accessToken, account.externalSellerId, listing.externalId, announcement.price);
    await updateShopeeStock(app, account.accessToken, account.externalSellerId, listing.externalId, units);
    await unlistShopeeItem(app, account.accessToken, account.externalSellerId, listing.externalId, paused);
  }

  private async pushStock(account: Account, listing: Listing, units: number): Promise<void> {
    if (account.channel === 'MERCADO_LIVRE') {
      await updateMercadoLivreStock(account.accessToken, listing.externalId, units);
      return;
    }
    if (account.channel === 'AMAZON') {
      await updateAmazonStock(
        account.accessToken,
        account.externalSellerId,
        listing.externalId,
        listing.categoryId,
        units,
      );
      return;
    }
    await updateShopeeStock(
      await this.credentials.shopeeApp(account.organizationId),
      account.accessToken,
      account.externalSellerId,
      listing.externalId,
      units,
    );
  }

  private assertStockedProduct(product: ProductRow): void {
    if (product.kind !== 'PRODUCT' || !product.trackStock) {
      throw domainProblem(
        'MARKETPLACE_PRODUCT',
        'Só produtos com controle de estoque podem ser anunciados.',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
  }

  private assertForSale(product: ProductRow): void {
    if (!this.forSale(product)) {
      throw domainProblem(
        'MARKETPLACE_PRODUCT',
        'O produto precisa estar à venda para ser anunciado.',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
  }

  private forSale(product: ProductRow): boolean {
    return product.status === 'ACTIVE' && product.active;
  }

  private requireShop(shopId: string | undefined): string {
    if (!shopId) {
      throw domainProblem(
        'MARKETPLACE_SHOP',
        'A Shopee não devolveu a loja. Autorize novamente.',
        HttpStatus.CONFLICT,
      );
    }
    return shopId;
  }

  private requireSeller(sellerId: string | undefined): string {
    if (!sellerId?.trim()) {
      throw domainProblem(
        'MARKETPLACE_SHOP',
        'A Amazon não devolveu o vendedor. Autorize novamente.',
        HttpStatus.CONFLICT,
      );
    }
    return sellerId.trim();
  }

  private asChannel(value: string): MarketplaceChannel {
    if (value === 'SHOPEE' || value === 'AMAZON') return value;
    return 'MERCADO_LIVRE';
  }

  private async requireProduct(organizationId: string, productId: string): Promise<ProductRow> {
    const [product] = await this.database.db
      .select()
      .from(products)
      .where(and(eq(products.organizationId, organizationId), eq(products.id, productId)))
      .limit(1);
    if (!product) throw new NotFoundException('Product not found');
    return product;
  }

  private async activeAccount(organizationId: string, channel: MarketplaceChannel): Promise<Account> {
    const [account] = await this.database.db
      .select()
      .from(marketplaceAccounts)
      .where(
        and(eq(marketplaceAccounts.organizationId, organizationId), eq(marketplaceAccounts.channel, channel)),
      )
      .limit(1);
    if (!account?.active || !account.accessToken) {
      throw domainProblem(
        'MARKETPLACE_ACCOUNT',
        'Conecte a conta deste marketplace antes de anunciar.',
        HttpStatus.CONFLICT,
      );
    }
    return account;
  }

  private async freshAccount(account: Account): Promise<Account> {
    if (!account.refreshToken) {
      throw domainProblem(
        'MARKETPLACE_ACCOUNT',
        'Conecte a conta deste marketplace novamente.',
        HttpStatus.CONFLICT,
      );
    }
    if (account.expiresAt.getTime() > Date.now() + 60_000) return account;
    const next =
      account.channel === 'MERCADO_LIVRE'
        ? await refreshMercadoLivreToken(account.refreshToken, await this.credentials.mercadoLivreApp(account.organizationId))
        : account.channel === 'AMAZON'
          ? await refreshAmazonToken(account.refreshToken, await this.credentials.amazonApp(account.organizationId))
          : await refreshShopeeToken(
              await this.credentials.shopeeApp(account.organizationId),
              account.refreshToken,
              account.externalSellerId,
            );
    const [saved] = await this.database.db
      .update(marketplaceAccounts)
      .set({
        accessToken: next.accessToken,
        refreshToken: next.refreshToken,
        expiresAt: next.expiresAt,
        updatedAt: new Date(),
      })
      .where(
        and(eq(marketplaceAccounts.organizationId, account.organizationId), eq(marketplaceAccounts.id, account.id)),
      )
      .returning();
    return saved ?? { ...account, ...next };
  }

  private async loadListing(
    organizationId: string,
    listingId: string,
  ): Promise<{ listing: Listing; account: Account }> {
    const [row] = await this.listingsOf(organizationId, undefined, listingId);
    if (!row) throw new NotFoundException('Marketplace listing not found');
    if (!row.account.active || !row.account.accessToken) {
      throw domainProblem(
        'MARKETPLACE_ACCOUNT',
        'Conecte a conta deste marketplace novamente.',
        HttpStatus.CONFLICT,
      );
    }
    return row;
  }

  private listingsOf(organizationId: string, productId?: string, listingId?: string) {
    const filters = [eq(marketplaceListings.organizationId, organizationId)];
    if (productId) filters.push(eq(marketplaceListings.productId, productId));
    if (listingId) filters.push(eq(marketplaceListings.id, listingId));
    return this.database.db
      .select({ listing: marketplaceListings, account: marketplaceAccounts })
      .from(marketplaceListings)
      .innerJoin(
        marketplaceAccounts,
        and(
          eq(marketplaceAccounts.organizationId, marketplaceListings.organizationId),
          eq(marketplaceAccounts.id, marketplaceListings.accountId),
        ),
      )
      .where(and(...filters));
  }

  private async availableUnits(organizationId: string, productId: string): Promise<number> {
    const [row] = await this.database.db
      .select({
        available: sql<string>`coalesce(sum(${stockBalances.quantity} - ${stockBalances.reservedQuantity}), 0)::text`,
      })
      .from(stockBalances)
      .where(and(eq(stockBalances.organizationId, organizationId), eq(stockBalances.productId, productId)));
    return marketplaceUnits(row?.available ?? 0);
  }

  private async rememberError(organizationId: string, listingId: string, message: string): Promise<void> {
    await this.database.db
      .update(marketplaceListings)
      .set({ lastError: message.slice(0, 500), updatedAt: new Date() })
      .where(and(eq(marketplaceListings.organizationId, organizationId), eq(marketplaceListings.id, listingId)));
  }

  private accountView(account: Account | null): MarketplaceAccountView | null {
    if (!account) return null;
    return {
      id: account.id,
      channel: this.asChannel(account.channel),
      sellerName: account.sellerName,
      externalSellerId: account.externalSellerId,
      active: account.active,
      expiresAt: account.expiresAt.toISOString(),
    };
  }

  private listingView(listing: Listing, channel: string): MarketplaceListingView {
    const resolved = this.asChannel(channel);
    const images = listing.imageUrls.length > 0 ? listing.imageUrls : [listing.imageUrl];
    return {
      id: listing.id,
      channel: resolved,
      externalId: listing.externalId,
      status: listing.status === 'PAUSED' ? 'PAUSED' : 'ACTIVE',
      categoryId: listing.categoryId,
      title: listing.title,
      description: listing.description,
      price: listing.price,
      condition: listing.condition === 'USED' ? 'USED' : 'NEW',
      listingType:
        listing.listingType === 'gold_pro' || listing.listingType === 'free' || listing.listingType === 'gold_special'
          ? listing.listingType
          : null,
      brand: listing.brand,
      gtin: listing.gtin,
      imageUrls: images,
      weightKg: listing.weightKg,
      packageLengthCm: listing.packageLength,
      packageWidthCm: listing.packageWidth,
      packageHeightCm: listing.packageHeight,
      warrantyType:
        listing.warrantyType === 'NONE' || listing.warrantyType === 'SELLER' || listing.warrantyType === 'FACTORY'
          ? listing.warrantyType
          : null,
      warrantyDays: listing.warrantyDays,
      logisticId: listing.logisticId,
      attributes: Array.isArray(listing.attributes) ? listing.attributes : [],
      lastError: listing.lastError,
      syncedAt: listing.syncedAt?.toISOString() ?? null,
    };
  }

  private announcement(
    channel: MarketplaceChannel,
    input: AnnouncementInput,
    product: ProductRow,
  ): Announcement {
    const title = marketplaceTitle(input.title, channel === 'MERCADO_LIVRE' ? 60 : channel === 'SHOPEE' ? 120 : 200);
    const description = marketplaceDescription(input.description);
    const price = marketplacePrice(input.price);
    if (channel === 'SHOPEE') {
      shopeeCategoryId(input.categoryId);
      if (input.weightKg == null || input.packageLengthCm == null || input.packageWidthCm == null || input.packageHeightCm == null) {
        throw domainProblem(
          'MARKETPLACE_PACKAGE',
          'A Shopee exige peso e as três medidas da embalagem, em centímetros.',
          HttpStatus.UNPROCESSABLE_ENTITY,
        );
      }
    }
    if (channel === 'MERCADO_LIVRE' && input.warrantyType && input.warrantyType !== 'NONE' && (input.warrantyDays ?? 0) < 1) {
      throw domainProblem(
        'MARKETPLACE_WARRANTY',
        'Informe a quantidade de dias da garantia.',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
    const packageLength = input.packageLengthCm == null ? null : String(packageCentimeters(input.packageLengthCm));
    const packageWidth = input.packageWidthCm == null ? null : String(packageCentimeters(input.packageWidthCm));
    const packageHeight = input.packageHeightCm == null ? null : String(packageCentimeters(input.packageHeightCm));
    return {
      categoryId: channel === 'AMAZON' ? input.categoryId.trim().toUpperCase() : input.categoryId.trim(),
      title,
      description,
      price,
      condition: input.condition,
      brand: input.brand ?? null,
      gtin: input.gtin ?? null,
      imageUrls: input.imageUrls,
      weightKg: input.weightKg == null ? null : shopeeWeightKg(input.weightKg),
      packageLength,
      packageWidth,
      packageHeight,
      listingType: channel === 'MERCADO_LIVRE' ? input.listingType ?? 'gold_special' : null,
      warrantyType: channel === 'MERCADO_LIVRE' ? input.warrantyType ?? 'NONE' : null,
      warrantyDays:
        channel === 'MERCADO_LIVRE' && input.warrantyType && input.warrantyType !== 'NONE' ? input.warrantyDays ?? null : null,
      logisticId: channel === 'SHOPEE' ? input.logisticId ?? null : null,
      attributes: (input.attributes ?? []).filter((attribute) => attribute.value.trim()),
      sku: product.sku,
    };
  }

  private storedAnnouncement(listing: Listing, product: ProductRow, channel: MarketplaceChannel): Announcement {
    const images = listing.imageUrls.length > 0 ? listing.imageUrls : [listing.imageUrl];
    return this.announcement(
      channel,
      {
        categoryId: listing.categoryId,
        title: listing.title.trim() || product.name,
        description: listing.description.trim() || product.description || '',
        price: toDecimal(listing.price).greaterThan(0) ? listing.price : product.price,
        condition: listing.condition === 'USED' ? 'USED' : 'NEW',
        brand: listing.brand ?? product.brand ?? undefined,
        gtin: listing.gtin ?? product.barcode ?? undefined,
        imageUrls: images,
        weightKg: listing.weightKg ?? product.grossWeight,
        packageLengthCm: listing.packageLength ?? product.dimensionsLength,
        packageWidthCm: listing.packageWidth ?? product.dimensionsWidth,
        packageHeightCm: listing.packageHeight ?? product.dimensionsHeight,
        listingType:
          listing.listingType === 'gold_pro' || listing.listingType === 'free' || listing.listingType === 'gold_special'
            ? listing.listingType
            : undefined,
        warrantyType:
          listing.warrantyType === 'NONE' || listing.warrantyType === 'SELLER' || listing.warrantyType === 'FACTORY'
            ? listing.warrantyType
            : undefined,
        warrantyDays: listing.warrantyDays ?? undefined,
        logisticId: listing.logisticId ?? undefined,
        attributes: Array.isArray(listing.attributes) ? listing.attributes : [],
      },
      product,
    );
  }

  private listingColumns(announcement: Announcement) {
    return {
      categoryId: announcement.categoryId,
      imageUrl: announcement.imageUrls[0] ?? '',
      imageUrls: announcement.imageUrls,
      title: announcement.title,
      description: announcement.description,
      price: announcement.price,
      condition: announcement.condition,
      listingType: announcement.listingType,
      brand: announcement.brand,
      gtin: announcement.gtin,
      weightKg: announcement.weightKg,
      packageLength: announcement.packageLength,
      packageWidth: announcement.packageWidth,
      packageHeight: announcement.packageHeight,
      warrantyType: announcement.warrantyType,
      warrantyDays: announcement.warrantyDays,
      logisticId: announcement.logisticId,
      attributes: announcement.attributes,
    };
  }

  private amazonInput(announcement: Announcement, units: number): AmazonListingInput {
    const image = announcement.imageUrls.find((url) => url.startsWith('https://'));
    if (!image) {
      throw domainProblem(
        'MARKETPLACE_IMAGE',
        'A Amazon exige uma foto em endereço https público. O envio interno do Kommex não serve para a Amazon.',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
    if (!announcement.brand?.trim() || !announcement.gtin) {
      throw domainProblem(
        'MARKETPLACE_LISTING',
        'A Amazon exige marca e EAN.',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
    const value = (id: string) => announcement.attributes.find((item) => item.id === id)?.value ?? null;
    return {
      sku: announcement.sku,
      productType: announcement.categoryId,
      title: announcement.title,
      description: announcement.description,
      brand: announcement.brand,
      gtin: announcement.gtin,
      price: announcement.price,
      condition: announcement.condition,
      imageUrl: image,
      units,
      bullets: announcement.attributes
        .filter((item) => item.id === 'bullet_point')
        .map((item) => item.value)
        .slice(0, 5),
      manufacturer: value('manufacturer'),
      searchTerms: value('generic_keyword'),
      color: value('color'),
      size: value('size'),
      weightKg: announcement.weightKg,
      packageLengthCm: announcement.packageLength,
      packageWidthCm: announcement.packageWidth,
      packageHeightCm: announcement.packageHeight,
    };
  }

  private async channelImages(organizationId: string, urls: string[]): Promise<Array<string | Uint8Array>> {
    const images: Array<string | Uint8Array> = [];
    for (const url of urls) {
      const id = mediaId(url);
      images.push(id ? await this.media.bytes(organizationId, id) : url);
    }
    return images;
  }

  private async remoteListing(
    organizationId: string,
    announcement: Announcement,
    units: number,
    paused: boolean,
  ): Promise<RemoteListing> {
    const images = await this.channelImages(organizationId, announcement.imageUrls);
    return {
      title: announcement.title,
      description: announcement.description,
      price: announcement.price,
      categoryId: announcement.categoryId,
      imageUrls: announcement.imageUrls,
      images: images.map((image) => (typeof image === 'string' ? { source: image } : { bytes: image })),
      units,
      paused,
      condition: announcement.condition,
      sku: announcement.sku,
      brand: announcement.brand,
      gtin: announcement.gtin,
      listingType: announcement.listingType ?? 'gold_special',
      warrantyType: announcement.warrantyType,
      warrantyDays: announcement.warrantyDays,
      attributes: announcement.attributes,
    };
  }

  private async shopeeInput(organizationId: string, announcement: Announcement, units: number): Promise<ShopeeItemInput> {
    const length = announcement.packageLength == null ? null : Number(announcement.packageLength);
    const width = announcement.packageWidth == null ? null : Number(announcement.packageWidth);
    const height = announcement.packageHeight == null ? null : Number(announcement.packageHeight);
    return {
      title: announcement.title,
      description: announcement.description,
      sku: announcement.sku,
      categoryId: shopeeCategoryId(announcement.categoryId),
      price: announcement.price,
      units,
      weightKg: announcement.weightKg ?? shopeeWeightKg(null),
      imageUrls: await this.channelImages(organizationId, announcement.imageUrls),
      packageCm: length != null && width != null && height != null ? { length, width, height } : null,
      brand: announcement.brand,
      logisticId: announcement.logisticId,
      attributes: announcement.attributes,
    };
  }
}

type AnnouncementInput = {
  categoryId: string;
  title: string;
  description: string;
  price: string | number;
  condition: 'NEW' | 'USED';
  brand?: string;
  gtin?: string;
  imageUrls: string[];
  weightKg?: string | number | null;
  packageLengthCm?: string | number | null;
  packageWidthCm?: string | number | null;
  packageHeightCm?: string | number | null;
  listingType?: 'gold_special' | 'gold_pro' | 'free';
  warrantyType?: 'NONE' | 'SELLER' | 'FACTORY';
  warrantyDays?: number;
  logisticId?: number;
  attributes?: Array<{ id: string; value: string }>;
};

type Announcement = {
  categoryId: string;
  title: string;
  description: string;
  price: string;
  condition: 'NEW' | 'USED';
  brand: string | null;
  gtin: string | null;
  imageUrls: string[];
  weightKg: string | null;
  packageLength: string | null;
  packageWidth: string | null;
  packageHeight: string | null;
  listingType: 'gold_special' | 'gold_pro' | 'free' | null;
  warrantyType: 'NONE' | 'SELLER' | 'FACTORY' | null;
  warrantyDays: number | null;
  logisticId: number | null;
  attributes: Array<{ id: string; value: string }>;
  sku: string;
};
