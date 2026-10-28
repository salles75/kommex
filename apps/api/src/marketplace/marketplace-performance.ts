import { Injectable } from '@nestjs/common';
import type {
  MarketplaceChannel,
  MarketplacePerformance,
  MarketplacePricingPreview,
  MarketplacePricingPreviewRequest,
} from '@kommex/contracts';
import { and, eq, gte, inArray, lt, ne, sql } from 'drizzle-orm';
import Decimal from 'decimal.js';

import { DomainError } from '../common/http';
import { money, toDecimal } from '../common/numeric';
import { DatabaseService } from '../database/database.service';
import {
  marketplaceAccounts,
  marketplaceListings,
  marketplaceOrderImports,
  products,
  salesOrderItems,
  salesOrders,
} from '../database/schema';
import { emptyFee, mercadoLivrePublishedFee, shopeePublishedFee } from './channel-fees';

const DAY = 24 * 60 * 60 * 1000;

@Injectable()
export class MarketplacePerformanceService {
  constructor(private readonly database: DatabaseService) {}

  async performance(organizationId: string, days: number): Promise<MarketplacePerformance> {
    const until = new Date();
    const since = new Date(until.getTime() - days * DAY);
    const previousSince = new Date(since.getTime() - days * DAY);
    const [current, previousRevenue, listings] = await Promise.all([
      this.window(organizationId, since, until),
      this.revenue(organizationId, previousSince, since),
      this.listings(organizationId),
    ]);
    const sold = new Set(current.productIds);
    const quiet = listings
      .filter((listing) => !sold.has(listing.productId))
      .slice(0, 8)
      .map((listing) => ({
        id: listing.id,
        channel: this.channel(listing.channel),
        title: listing.title,
        sku: listing.sku,
      }));
    const orders = current.orders;
    const averageTicket = orders > 0 ? money(current.revenue.div(orders)).toFixed(2) : null;
    const revenueChangePercent = previousRevenue.greaterThan(0)
      ? money(current.revenue.minus(previousRevenue).div(previousRevenue).mul(100)).toFixed(2)
      : null;
    const feesComplete = current.unpricedFees === 0;
    const costComplete = current.costMissing === 0;
    const contribution =
      feesComplete && costComplete ? money(current.revenue.minus(current.cost).minus(current.fees)).toFixed(2) : null;
    return {
      days,
      listingsActive: listings.length,
      productsListed: new Set(listings.map((listing) => listing.productId)).size,
      orders,
      units: current.units.toDecimalPlaces(4).toString(),
      revenue: current.revenue.toFixed(2),
      previousRevenue: previousRevenue.toFixed(2),
      revenueChangePercent,
      cost: costComplete ? current.cost.toFixed(2) : null,
      costMissingLines: current.costMissing,
      estimatedFees: feesComplete ? current.fees.toFixed(2) : null,
      feesComplete,
      contribution,
      averageTicket,
      quietListings: quiet,
      notice:
        'A tarifa é a tabela publicada do Mercado Livre (clássico) e da Shopee, aplicada no total do pedido. Não é a tarifa da categoria. Pedido da Amazon fica de fora dessa conta. O imposto não vem na venda importada: ele entra no precificador.',
    };
  }

  preview(input: MarketplacePricingPreviewRequest): MarketplacePricingPreview {
    const price = money(toDecimal(input.price.replace(',', '.')));
    const cost = money(toDecimal(input.cost.replace(',', '.')));
    const taxPercent = money(toDecimal((input.taxPercent ?? '0').replace(',', '.')));
    if (taxPercent.lessThan(0) || taxPercent.greaterThan(100)) {
      throw new DomainError('A alíquota de imposto fica entre 0 e 100.');
    }
    const taxAmount = money(price.mul(taxPercent).div(100));
    const quote =
      input.channel === 'SHOPEE'
        ? shopeePublishedFee(price.toFixed(2))
        : input.channel === 'MERCADO_LIVRE'
          ? mercadoLivrePublishedFee(price.toFixed(2), input.listingType ?? 'gold_special')
          : emptyFee(
              'AMAZON',
              price.toFixed(2),
              'A tarifa da Amazon depende da categoria no Seller Central. O lucro abaixo ainda não desconta essa tarifa.',
            );
    const fee = quote.feeAmount == null ? null : money(quote.feeAmount);
    const profit = money(price.minus(taxAmount).minus(cost).minus(fee ?? 0));
    const margin = price.greaterThan(0) ? money(profit.div(price).mul(100)) : money(0);
    return {
      channel: input.channel,
      price: price.toFixed(2),
      cost: cost.toFixed(2),
      taxPercent: taxPercent.toFixed(2),
      taxAmount: taxAmount.toFixed(2),
      feeAmount: fee ? fee.toFixed(2) : null,
      profit: profit.toFixed(2),
      marginPercent: margin.toFixed(2),
      beforeFee: fee == null,
      notice:
        input.channel === 'AMAZON'
          ? (quote.notice ?? '')
          : input.channel === 'SHOPEE'
            ? 'Tabela publicada da Shopee para vendedor CNPJ, aplicada neste preço. O subsídio de frete fica de fora.'
            : 'Tabela publicada do Mercado Livre para o tipo escolhido. Não é a tarifa da categoria.',
    };
  }

  private async window(organizationId: string, since: Date, until: Date) {
    const rows = await this.database.db
      .select({
        salesOrderId: marketplaceOrderImports.salesOrderId,
        channel: marketplaceOrderImports.channel,
        total: salesOrders.total,
        status: salesOrders.status,
      })
      .from(marketplaceOrderImports)
      .innerJoin(
        salesOrders,
        and(
          eq(salesOrders.organizationId, marketplaceOrderImports.organizationId),
          eq(salesOrders.id, marketplaceOrderImports.salesOrderId),
        ),
      )
      .where(
        and(
          eq(marketplaceOrderImports.organizationId, organizationId),
          gte(marketplaceOrderImports.createdAt, since),
          lt(marketplaceOrderImports.createdAt, until),
          ne(salesOrders.status, 'CANCELED'),
          ne(salesOrders.status, 'DRAFT'),
        ),
      );
    let revenue = money(0);
    let fees = money(0);
    let unpricedFees = 0;
    for (const row of rows) {
      const total = money(row.total ?? 0);
      revenue = money(revenue.plus(total));
      const fee = this.fee(this.channel(row.channel), total);
      if (fee == null) unpricedFees += 1;
      else fees = money(fees.plus(fee));
    }
    const orderIds = rows.map((row) => row.salesOrderId);
    let units = new Decimal(0);
    let cost = money(0);
    let costMissing = 0;
    const productIds: string[] = [];
    if (orderIds.length > 0) {
      const lines = await this.database.db
        .select({
          productId: salesOrderItems.productId,
          quantity: salesOrderItems.quantity,
          costPrice: products.costPrice,
        })
        .from(salesOrderItems)
        .innerJoin(
          products,
          and(eq(products.organizationId, salesOrderItems.organizationId), eq(products.id, salesOrderItems.productId)),
        )
        .where(and(eq(salesOrderItems.organizationId, organizationId), inArray(salesOrderItems.salesOrderId, orderIds)));
      for (const line of lines) {
        const quantity = toDecimal(line.quantity);
        units = units.plus(quantity);
        productIds.push(line.productId);
        if (line.costPrice == null) costMissing += 1;
        else cost = money(cost.plus(money(toDecimal(line.costPrice).mul(quantity))));
      }
    }
    return { orders: rows.length, revenue, fees, unpricedFees, units, cost, costMissing, productIds };
  }

  private async revenue(organizationId: string, since: Date, until: Date): Promise<Decimal> {
    const rows = await this.database.db
      .select({ total: salesOrders.total })
      .from(marketplaceOrderImports)
      .innerJoin(
        salesOrders,
        and(
          eq(salesOrders.organizationId, marketplaceOrderImports.organizationId),
          eq(salesOrders.id, marketplaceOrderImports.salesOrderId),
        ),
      )
      .where(
        and(
          eq(marketplaceOrderImports.organizationId, organizationId),
          gte(marketplaceOrderImports.createdAt, since),
          lt(marketplaceOrderImports.createdAt, until),
          ne(salesOrders.status, 'CANCELED'),
          ne(salesOrders.status, 'DRAFT'),
        ),
      );
    return rows.reduce((sum, row) => money(sum.plus(row.total ?? 0)), money(0));
  }

  private listings(organizationId: string) {
    return this.database.db
      .select({
        id: marketplaceListings.id,
        channel: marketplaceAccounts.channel,
        title: marketplaceListings.title,
        sku: sql<string>`coalesce(${marketplaceListings.sellerSku}, ${products.sku})`,
        productId: marketplaceListings.productId,
      })
      .from(marketplaceListings)
      .innerJoin(
        marketplaceAccounts,
        and(
          eq(marketplaceAccounts.organizationId, marketplaceListings.organizationId),
          eq(marketplaceAccounts.id, marketplaceListings.accountId),
        ),
      )
      .innerJoin(
        products,
        and(eq(products.organizationId, marketplaceListings.organizationId), eq(products.id, marketplaceListings.productId)),
      )
      .where(and(eq(marketplaceListings.organizationId, organizationId), eq(marketplaceListings.status, 'ACTIVE')));
  }

  private fee(channel: MarketplaceChannel, total: Decimal): Decimal | null {
    if (total.lessThanOrEqualTo(0)) return money(0);
    if (channel === 'AMAZON') return null;
    const quote =
      channel === 'SHOPEE'
        ? shopeePublishedFee(total.toFixed(2))
        : mercadoLivrePublishedFee(total.toFixed(2), 'gold_special');
    return quote.feeAmount == null ? null : money(quote.feeAmount);
  }

  private channel(value: string): MarketplaceChannel {
    if (value === 'SHOPEE' || value === 'AMAZON') return value;
    return 'MERCADO_LIVRE';
  }
}
