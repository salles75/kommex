import { Controller, Get, Injectable, Module } from '@nestjs/common';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service';
import {
  customers,
  inventoryTransfers,
  products,
  purchaseOrders,
  purchaseReturns,
  salesOrders,
  salesReturns,
  stockBalances,
  suppliers,
} from '../database/schema';
import { AuthenticatedUser } from '../identity/identity.module';
import { CurrentTenant } from '../tenants/tenants.module';

@Injectable()
export class DashboardService {
  constructor(private readonly database: DatabaseService) {}

  async summary(organizationId: string) {
    const [
      customerCount,
      productCount,
      stock,
      sales,
      supplierCount,
      openPurchases,
      openTransfers,
      openSalesReturns,
      openPurchaseReturns,
    ] = await Promise.all([
      this.database.db
        .select({ value: sql<number>`count(*)::int` })
        .from(customers)
        .where(eq(customers.organizationId, organizationId)),
      this.database.db
        .select({ value: sql<number>`count(*)::int` })
        .from(products)
        .where(and(eq(products.organizationId, organizationId), eq(products.active, true))),
      this.database.db
        .select({
          quantity: sql<string>`coalesce(sum(${stockBalances.quantity}), 0)`,
          reserved: sql<string>`coalesce(sum(${stockBalances.reservedQuantity}), 0)`,
        })
        .from(stockBalances)
        .where(eq(stockBalances.organizationId, organizationId)),
      this.database.db
        .select({
          count: sql<number>`count(*)::int`,
          revenue: sql<string>`coalesce(sum(${salesOrders.total}), 0)`,
        })
        .from(salesOrders)
        .where(
          and(eq(salesOrders.organizationId, organizationId), eq(salesOrders.status, 'CONFIRMED')),
        ),
      this.database.db
        .select({ value: sql<number>`count(*)::int` })
        .from(suppliers)
        .where(eq(suppliers.organizationId, organizationId)),
      this.database.db
        .select({ value: sql<number>`count(*)::int` })
        .from(purchaseOrders)
        .where(
          and(
            eq(purchaseOrders.organizationId, organizationId),
            inArray(purchaseOrders.status, ['DRAFT', 'APPROVED']),
          ),
        ),
      this.database.db
        .select({ value: sql<number>`count(*)::int` })
        .from(inventoryTransfers)
        .where(
          and(
            eq(inventoryTransfers.organizationId, organizationId),
            eq(inventoryTransfers.status, 'DRAFT'),
          ),
        ),
      this.database.db
        .select({ value: sql<number>`count(*)::int` })
        .from(salesReturns)
        .where(
          and(eq(salesReturns.organizationId, organizationId), eq(salesReturns.status, 'DRAFT')),
        ),
      this.database.db
        .select({ value: sql<number>`count(*)::int` })
        .from(purchaseReturns)
        .where(
          and(
            eq(purchaseReturns.organizationId, organizationId),
            eq(purchaseReturns.status, 'DRAFT'),
          ),
        ),
    ]);
    return {
      customers: customerCount[0]?.value ?? 0,
      activeProducts: productCount[0]?.value ?? 0,
      stockQuantity: Number(stock[0]?.quantity ?? 0),
      reservedStockQuantity: Number(stock[0]?.reserved ?? 0),
      confirmedOrders: sales[0]?.count ?? 0,
      confirmedRevenue: Number(sales[0]?.revenue ?? 0),
      suppliers: supplierCount[0]?.value ?? 0,
      openPurchaseOrders: openPurchases[0]?.value ?? 0,
      openTransfers: openTransfers[0]?.value ?? 0,
      openReturns: (openSalesReturns[0]?.value ?? 0) + (openPurchaseReturns[0]?.value ?? 0),
    };
  }
}

@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get()
  summary(@CurrentTenant() principal: AuthenticatedUser) {
    return this.dashboard.summary(principal.organizationId);
  }
}

@Module({
  controllers: [DashboardController],
  providers: [DashboardService],
})
export class DashboardModule {}
