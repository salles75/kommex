import { Controller, Get, Module, Query } from '@nestjs/common';
import { SalesDayQuery, salesDayQuerySchema } from '@kommex/contracts';
import Decimal from 'decimal.js';
import { and, eq, sql } from 'drizzle-orm';

import { ZodValidationPipe } from '../common/http';
import { DatabaseService } from '../database/database.service';
import { products, salesOrders, stockBalances } from '../database/schema';
import { assertPermission, type AuthenticatedUser } from '../identity/identity.module';
import { CurrentTenant } from '../tenants/tenants.module';
import { commissionAmount } from './report-calculations';

@Controller('reports')
export class ReportsController {
  constructor(private readonly database: DatabaseService) {}

  @Get('sales-day')
  async salesDay(
    @CurrentTenant() principal: AuthenticatedUser,
    @Query(new ZodValidationPipe(salesDayQuerySchema)) query: SalesDayQuery,
  ) {
    assertPermission(principal, 'reports.read');
    const [row] = await this.database.db
      .select({
        confirmedCount: sql<number>`count(*) filter (where ${salesOrders.status} in ('CONFIRMED', 'RESERVED', 'PICKING', 'SHIPPED'))::int`,
        canceledCount: sql<number>`count(*) filter (where ${salesOrders.status} = 'CANCELED')::int`,
        total: sql<string>`coalesce(sum(${salesOrders.total}) filter (where ${salesOrders.status} in ('CONFIRMED', 'RESERVED', 'PICKING', 'SHIPPED')), 0)`,
      })
      .from(salesOrders)
      .where(
        and(
          eq(salesOrders.organizationId, principal.organizationId),
          sql`${salesOrders.confirmedAt}::date = ${query.date}::date`,
        ),
      );
    return {
      date: query.date,
      confirmedCount: row?.confirmedCount ?? 0,
      canceledCount: row?.canceledCount ?? 0,
      total: Number(row?.total ?? 0),
    };
  }

  @Get('commissions')
  async commissions(
    @CurrentTenant() principal: AuthenticatedUser,
    @Query(new ZodValidationPipe(salesDayQuerySchema)) query: SalesDayQuery,
  ) {
    assertPermission(principal, 'reports.read');
    const rows = await this.database.db.execute<{
      sellerUserId: string;
      sellerName: string;
      commissionPercent: string;
      sales: string;
    }>(sql`
      select so.seller_user_id as "sellerUserId",
             u.name as "sellerName",
             coalesce(m.commission_percent, 0) as "commissionPercent",
             coalesce(sum(so.total), 0) as sales
      from sales_orders so
      inner join users u on u.id = so.seller_user_id
      left join organization_memberships m
        on m.organization_id = so.organization_id
       and m.user_id = so.seller_user_id
      where so.organization_id = ${principal.organizationId}
        and so.confirmed_at::date = ${query.date}::date
        and so.status not in ('DRAFT', 'CANCELED')
      group by so.seller_user_id, u.name, m.commission_percent
      order by u.name
    `);
    return rows.rows.map((row) => {
      const sales = new Decimal(row.sales);
      const percent = new Decimal(row.commissionPercent);
      return {
        sellerUserId: row.sellerUserId,
        sellerName: row.sellerName,
        commissionPercent: percent.toNumber(),
        sales: sales.toNumber(),
        commission: commissionAmount(sales, percent).toNumber(),
      };
    });
  }

  @Get('replenishment')
  async replenishment(@CurrentTenant() principal: AuthenticatedUser) {
    assertPermission(principal, 'reports.read');
    const rows = await this.database.db
      .select({
        productId: products.id,
        sku: products.sku,
        name: products.name,
        minimumStock: products.minimumStock,
        quantity: sql<string>`coalesce(sum(${stockBalances.quantity}), 0)`,
      })
      .from(products)
      .leftJoin(
        stockBalances,
        and(
          eq(stockBalances.organizationId, products.organizationId),
          eq(stockBalances.productId, products.id),
        ),
      )
      .where(and(eq(products.organizationId, principal.organizationId), eq(products.active, true)))
      .groupBy(products.id);
    return rows
      .filter((row) => row.minimumStock != null && Number(row.quantity) < Number(row.minimumStock))
      .map((row) => ({
        productId: row.productId,
        sku: row.sku,
        name: row.name,
        quantity: Number(row.quantity),
        minimumStock: Number(row.minimumStock),
      }));
  }
}

@Module({
  controllers: [ReportsController],
})
export class ReportsModule {}
