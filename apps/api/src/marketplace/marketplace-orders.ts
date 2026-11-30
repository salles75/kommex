import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { roleSchema, type MarketplaceChannel } from '@kommex/contracts';
import { and, desc, eq, isNull } from 'drizzle-orm';

import { DatabaseService } from '../database/database.service';
import {
  customers,
  marketplaceAccounts,
  marketplaceOrderImports,
  notifications,
  organizationMemberships,
  products,
  salesOrders,
  users,
  warehouses,
} from '../database/schema';
import type { AuthenticatedUser } from '../identity/identity.module';
import { SalesService } from '../sales/sales.service';
import { listAmazonOrders, refreshAmazonToken, type ChannelOrder } from './amazon';
import { listMercadoLivreOrders, refreshMercadoLivreToken } from './mercado-livre';
import { MarketplaceCredentials } from './marketplace.credentials';
import { listShopeeOrders, refreshShopeeToken } from './shopee';

const CHANNEL_LABEL: Record<MarketplaceChannel, string> = {
  MERCADO_LIVRE: 'Mercado Livre',
  SHOPEE: 'Shopee',
  AMAZON: 'Amazon',
};

export interface MarketplaceSaleView {
  id: string;
  channel: MarketplaceChannel;
  externalOrderId: string;
  salesOrderId: string;
  salesOrderNumber: string | null;
  total: string | null;
  status: string | null;
  createdAt: string;
}

export interface MarketplaceSyncResult {
  imported: number;
  notices: string[];
}

export interface NotificationView {
  id: string;
  title: string;
  body: string;
  readAt: string | null;
  createdAt: string;
}

@Injectable()
export class MarketplaceOrdersService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MarketplaceOrdersService.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly database: DatabaseService,
    private readonly credentials: MarketplaceCredentials,
    private readonly sales: SalesService,
  ) {}

  onModuleInit(): void {
    if (process.env.JEST_WORKER_ID) return;
    this.timer = setInterval(() => {
      void this.syncConnected().catch((error: unknown) => {
        const message = error instanceof Error ? error.message : 'falha desconhecida';
        this.logger.warn(`Busca de vendas dos marketplaces: ${message}`);
      });
    }, 180_000);
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async list(organizationId: string): Promise<MarketplaceSaleView[]> {
    const rows = await this.database.db
      .select({
        id: marketplaceOrderImports.id,
        channel: marketplaceOrderImports.channel,
        externalOrderId: marketplaceOrderImports.externalOrderId,
        salesOrderId: marketplaceOrderImports.salesOrderId,
        number: salesOrders.number,
        total: salesOrders.total,
        status: salesOrders.status,
        createdAt: marketplaceOrderImports.createdAt,
      })
      .from(marketplaceOrderImports)
      .leftJoin(
        salesOrders,
        and(
          eq(salesOrders.organizationId, marketplaceOrderImports.organizationId),
          eq(salesOrders.id, marketplaceOrderImports.salesOrderId),
        ),
      )
      .where(eq(marketplaceOrderImports.organizationId, organizationId))
      .orderBy(desc(marketplaceOrderImports.createdAt))
      .limit(100);
    return rows.map((row) => ({
      id: row.id,
      channel: row.channel === 'SHOPEE' || row.channel === 'AMAZON' ? row.channel : 'MERCADO_LIVRE',
      externalOrderId: row.externalOrderId,
      salesOrderId: row.salesOrderId,
      salesOrderNumber: row.number != null ? String(row.number) : null,
      total: row.total,
      status: row.status,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async sync(principal: AuthenticatedUser): Promise<MarketplaceSyncResult> {
    const accounts = await this.database.db
      .select()
      .from(marketplaceAccounts)
      .where(
        and(
          eq(marketplaceAccounts.organizationId, principal.organizationId),
          eq(marketplaceAccounts.active, true),
        ),
      );
    const result: MarketplaceSyncResult = { imported: 0, notices: [] };
    for (const account of accounts) {
      const channel = account.channel === 'SHOPEE' || account.channel === 'AMAZON' ? account.channel : 'MERCADO_LIVRE';
      try {
        const fresh = await this.freshToken(account);
        const orders = await this.remoteOrders(channel, principal.organizationId, fresh.accessToken, fresh.externalSellerId);
        for (const order of orders) {
          const imported = await this.importOrder(principal, channel, order);
          if (imported === 'imported') result.imported += 1;
          if (imported !== 'imported' && imported !== 'exists') result.notices.push(imported);
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Não foi possível ler os pedidos.';
        result.notices.push(`${CHANNEL_LABEL[channel]}: ${message}`);
      }
    }
    return result;
  }

  async notifications(organizationId: string): Promise<NotificationView[]> {
    const rows = await this.database.db
      .select()
      .from(notifications)
      .where(eq(notifications.organizationId, organizationId))
      .orderBy(desc(notifications.createdAt))
      .limit(40);
    return rows.map((row) => ({
      id: row.id,
      title: row.title,
      body: row.body,
      readAt: row.readAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async markRead(organizationId: string): Promise<void> {
    await this.database.db
      .update(notifications)
      .set({ readAt: new Date() })
      .where(and(eq(notifications.organizationId, organizationId), isNull(notifications.readAt)));
  }

  async clear(organizationId: string): Promise<void> {
    await this.database.db.delete(notifications).where(eq(notifications.organizationId, organizationId));
  }

  private async syncConnected(): Promise<void> {
    const owners = await this.database.db
      .select({
        userId: organizationMemberships.userId,
        membershipId: organizationMemberships.id,
        organizationId: organizationMemberships.organizationId,
        role: organizationMemberships.role,
        email: users.email,
      })
      .from(organizationMemberships)
      .innerJoin(users, eq(users.id, organizationMemberships.userId))
      .where(and(eq(organizationMemberships.role, 'OWNER'), eq(organizationMemberships.active, true)));
    for (const owner of owners) {
      const role = roleSchema.safeParse(owner.role);
      if (!role.success) continue;
      await this.sync({
        userId: owner.userId,
        membershipId: owner.membershipId,
        organizationId: owner.organizationId,
        organizationSlug: '',
        role: role.data,
        email: owner.email,
      });
    }
  }

  private async importOrder(
    principal: AuthenticatedUser,
    channel: MarketplaceChannel,
    order: ChannelOrder,
  ): Promise<'imported' | 'exists' | string> {
    const [existing] = await this.database.db
      .select({ id: marketplaceOrderImports.id })
      .from(marketplaceOrderImports)
      .where(
        and(
          eq(marketplaceOrderImports.organizationId, principal.organizationId),
          eq(marketplaceOrderImports.channel, channel),
          eq(marketplaceOrderImports.externalOrderId, order.externalId),
        ),
      )
      .limit(1);
    if (existing) return 'exists';

    const catalog = await this.database.db
      .select({ id: products.id, sku: products.sku })
      .from(products)
      .where(eq(products.organizationId, principal.organizationId));
    const bySku = new Map(catalog.map((product) => [product.sku.trim().toLowerCase(), product.id]));
    const matched = order.lines.flatMap((line) => {
      const productId = bySku.get(line.sku.trim().toLowerCase());
      return productId ? [{ productId, quantity: line.quantity, unitPrice: line.unitPrice }] : [];
    });
    const missing = order.lines.filter((line) => !bySku.has(line.sku.trim().toLowerCase())).map((line) => line.sku);
    if (matched.length === 0) {
      const body = `Pedido ${order.externalId} não entrou: nenhum SKU está no estoque (${missing.join(', ') || 'sem SKU'}).`;
      await this.notify(principal.organizationId, `Venda na ${CHANNEL_LABEL[channel]}`, body);
      return `${CHANNEL_LABEL[channel]} ${order.externalId}: ${body}`;
    }
    const [warehouse] = await this.database.db
      .select({ id: warehouses.id })
      .from(warehouses)
      .where(and(eq(warehouses.organizationId, principal.organizationId), eq(warehouses.active, true)))
      .limit(1);
    if (!warehouse) return `${CHANNEL_LABEL[channel]} ${order.externalId}: a empresa não tem depósito ativo.`;

    const customerId = await this.buyer(principal.organizationId, order.buyerName);
    const created = await this.sales.create(principal, {
      warehouseId: warehouse.id,
      customerId,
      channel: 'ORDER',
      paymentMode: 'CASH',
      notes: `Venda ${CHANNEL_LABEL[channel]} ${order.externalId}`.slice(0, 500),
      idempotencyKey: `mkt-${channel}-${order.externalId}`.slice(0, 120),
      items: matched,
    });
    const total = Number(created.total);
    await this.sales.confirm(
      principal,
      created.id,
      { tenders: [{ method: 'CARD', amount: Number.isFinite(total) ? total : 0 }] },
      { collectedExternally: true },
    );
    await this.database.db.insert(marketplaceOrderImports).values({
      organizationId: principal.organizationId,
      channel,
      externalOrderId: order.externalId,
      salesOrderId: created.id,
    });
    const skipped = missing.length > 0 ? ` Sem estoque para: ${missing.join(', ')}.` : '';
    await this.notify(
      principal.organizationId,
      `Venda na ${CHANNEL_LABEL[channel]}`,
      `Pedido ${order.externalId} de ${order.buyerName} entrou no Kommex.${skipped}`.slice(0, 500),
    );
    return 'imported';
  }

  private async buyer(organizationId: string, name: string): Promise<string> {
    const buyerName = name.trim().slice(0, 160) || 'Comprador marketplace';
    const [found] = await this.database.db
      .select({ id: customers.id })
      .from(customers)
      .where(and(eq(customers.organizationId, organizationId), eq(customers.name, buyerName)))
      .limit(1);
    if (found) return found.id;
    const [created] = await this.database.db
      .insert(customers)
      .values({ organizationId, name: buyerName, kind: 'PERSON' })
      .returning({ id: customers.id });
    return created!.id;
  }

  private async notify(organizationId: string, title: string, body: string): Promise<void> {
    const text = body.slice(0, 500);
    const [existing] = await this.database.db
      .select({ id: notifications.id })
      .from(notifications)
      .where(and(eq(notifications.organizationId, organizationId), eq(notifications.body, text)))
      .limit(1);
    if (existing) return;
    await this.database.db.insert(notifications).values({
      organizationId,
      title: title.slice(0, 160),
      body: text,
    });
  }

  private async freshToken(account: typeof marketplaceAccounts.$inferSelect): Promise<typeof account> {
    if (account.expiresAt.getTime() > Date.now() + 60_000) return account;
    const channel = account.channel === 'SHOPEE' || account.channel === 'AMAZON' ? account.channel : 'MERCADO_LIVRE';
    const next =
      channel === 'MERCADO_LIVRE'
        ? await refreshMercadoLivreToken(account.refreshToken, await this.credentials.mercadoLivreApp(account.organizationId))
        : channel === 'AMAZON'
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
      .where(and(eq(marketplaceAccounts.organizationId, account.organizationId), eq(marketplaceAccounts.id, account.id)))
      .returning();
    return saved ?? { ...account, ...next };
  }

  private remoteOrders(
    channel: MarketplaceChannel,
    organizationId: string,
    token: string,
    sellerId: string,
  ): Promise<ChannelOrder[]> {
    if (channel === 'MERCADO_LIVRE') return listMercadoLivreOrders(token, sellerId);
    if (channel === 'AMAZON') return listAmazonOrders(token);
    return this.credentials.shopeeApp(organizationId).then((app) => listShopeeOrders(app, token, sellerId));
  }
}
