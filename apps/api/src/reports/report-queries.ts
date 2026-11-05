import Decimal from 'decimal.js';
import { and, eq, sql } from 'drizzle-orm';

import { DatabaseService } from '../database/database.service';
import { toDecimal } from '../common/numeric';
import { products, salesOrders, stockBalances } from '../database/schema';
import { averageTicket, commissionAmount, periodChangePercent } from './report-calculations';

function asNumber(value: string | number | null | undefined): number {
  return Number(value ?? 0);
}

function shiftIsoDate(iso: string, days: number): string {
  const [year, month, day] = iso.split('-').map(Number);
  const date = new Date(Date.UTC(year!, (month ?? 1) - 1, day));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export async function loadSalesDay(
  database: DatabaseService,
  organizationId: string,
  date: string,
  span: 1 | 7 = 1,
) {
  const [row] = await database.db
    .select({
      confirmedCount: sql<number>`count(*) filter (where ${salesOrders.status} in ('CONFIRMED', 'RESERVED', 'PICKING', 'SHIPPED') and ${salesOrders.confirmedAt}::date between ${date}::date - (${span}::int - 1) and ${date}::date)::int`,
      canceledCount: sql<number>`count(*) filter (where ${salesOrders.status} = 'CANCELED' and ${salesOrders.confirmedAt}::date between ${date}::date - (${span}::int - 1) and ${date}::date)::int`,
      total: sql<string>`coalesce(sum(${salesOrders.total}) filter (where ${salesOrders.status} in ('CONFIRMED', 'RESERVED', 'PICKING', 'SHIPPED') and ${salesOrders.confirmedAt}::date between ${date}::date - (${span}::int - 1) and ${date}::date), 0)`,
      previousTotal: sql<string>`coalesce(sum(${salesOrders.total}) filter (where ${salesOrders.status} in ('CONFIRMED', 'RESERVED', 'PICKING', 'SHIPPED') and ${salesOrders.confirmedAt}::date between ${date}::date - (${span}::int * 2 - 1) and ${date}::date - ${span}::int), 0)`,
    })
    .from(salesOrders)
    .where(
      and(
        eq(salesOrders.organizationId, organizationId),
        sql`${salesOrders.confirmedAt}::date between ${date}::date - (${span}::int * 2 - 1) and ${date}::date`,
      ),
    );
  const total = toDecimal(row?.total ?? 0);
  const previousTotal = toDecimal(row?.previousTotal ?? 0);
  const confirmedCount = row?.confirmedCount ?? 0;
  const ticket = averageTicket(total, confirmedCount);
  const change = periodChangePercent(total, previousTotal);
  return {
    date,
    span,
    from: shiftIsoDate(date, -(span - 1)),
    to: date,
    confirmedCount,
    canceledCount: row?.canceledCount ?? 0,
    total: total.toNumber(),
    averageTicket: ticket ? ticket.toNumber() : null,
    previousTotal: previousTotal.toNumber(),
    changePercent: change ? change.toNumber() : null,
  };
}

export async function loadCommissions(database: DatabaseService, organizationId: string, date: string) {
  const rows = await database.db.execute<{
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
    where so.organization_id = ${organizationId}
      and so.confirmed_at::date = ${date}::date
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

export async function loadReplenishment(database: DatabaseService, organizationId: string) {
  const rows = await database.db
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
    .where(and(eq(products.organizationId, organizationId), eq(products.active, true)))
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

export interface SalesCharts {
  from: string;
  to: string;
  salesByDay: Array<{ day: string; total: number }>;
  salesBySeller: Array<{ sellerUserId: string; sellerName: string; sales: number }>;
  salesByCategory: Array<{ category: string; total: number }>;
}

export async function loadSalesCharts(
  database: DatabaseService,
  organizationId: string,
  date: string,
): Promise<SalesCharts> {
  const [byDay, bySeller, byCategory] = await Promise.all([
    database.db.execute<{ day: string; total: string }>(sql`
      select to_char(d::date, 'YYYY-MM-DD') as day,
             coalesce(sum(so.total), 0) as total
      from generate_series(${date}::date - 13, ${date}::date, interval '1 day') as d
      left join sales_orders so
        on so.organization_id = ${organizationId}
       and so.confirmed_at::date = d::date
       and so.status in ('CONFIRMED', 'RESERVED', 'PICKING', 'SHIPPED')
      group by d
      order by d
    `),
    database.db.execute<{ sellerUserId: string; sellerName: string; sales: string }>(sql`
      select so.seller_user_id as "sellerUserId",
             u.name as "sellerName",
             coalesce(sum(so.total), 0) as sales
      from sales_orders so
      inner join users u on u.id = so.seller_user_id
      where so.organization_id = ${organizationId}
        and so.confirmed_at::date between ${date}::date - 13 and ${date}::date
        and so.status in ('CONFIRMED', 'RESERVED', 'PICKING', 'SHIPPED')
      group by so.seller_user_id, u.name
      order by sales desc, u.name
    `),
    database.db.execute<{ category: string; total: string }>(sql`
      select coalesce(nullif(btrim(p.category), ''), 'Sem categoria') as category,
             coalesce(sum(i.line_total), 0) as total
      from sales_order_items i
      inner join sales_orders so
        on so.organization_id = i.organization_id
       and so.id = i.sales_order_id
      inner join products p
        on p.organization_id = i.organization_id
       and p.id = i.product_id
      where i.organization_id = ${organizationId}
        and so.confirmed_at::date between ${date}::date - 13 and ${date}::date
        and so.status in ('CONFIRMED', 'RESERVED', 'PICKING', 'SHIPPED')
      group by 1
      order by total desc, category
    `),
  ]);
  const salesByDay = byDay.rows.map((row) => ({ day: row.day, total: asNumber(row.total) }));
  return {
    from: salesByDay[0]?.day ?? date,
    to: date,
    salesByDay,
    salesBySeller: bySeller.rows.map((row) => ({
      sellerUserId: row.sellerUserId,
      sellerName: row.sellerName,
      sales: asNumber(row.sales),
    })),
    salesByCategory: byCategory.rows.map((row) => ({
      category: row.category,
      total: asNumber(row.total),
    })),
  };
}
