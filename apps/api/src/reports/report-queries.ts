import Decimal from 'decimal.js';
import { and, eq, sql } from 'drizzle-orm';

import { HttpStatus } from '@nestjs/common';

import { domainProblem } from '../common/http';
import { DatabaseService } from '../database/database.service';
import { money, quantityDecimal, toDecimal } from '../common/numeric';
import { products, salesOrders, stockBalances } from '../database/schema';
import { averageTicket, classifyAbc, commissionAmount, periodChangePercent } from './report-calculations';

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

function inclusiveDays(from: string, to: string): number {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  return Math.round((end - start) / 86_400_000) + 1;
}

export function assertReportPeriod(from: string, to: string): void {
  if (from > to) {
    throw domainProblem(
      'REPORT_PERIOD',
      'A data inicial não pode ser depois da data final.',
      HttpStatus.UNPROCESSABLE_ENTITY,
    );
  }
  if (inclusiveDays(from, to) > 366) {
    throw domainProblem(
      'REPORT_PERIOD',
      'O período pode ter no máximo 366 dias.',
      HttpStatus.UNPROCESSABLE_ENTITY,
    );
  }
}

export async function loadSalesReport(database: DatabaseService, organizationId: string, from: string, to: string) {
  assertReportPeriod(from, to);
  const [summary, byDay, bySeller] = await Promise.all([
    database.db.execute<{ confirmedCount: number; canceledCount: number; total: string }>(sql`
      select count(*) filter (
               where status in ('CONFIRMED', 'RESERVED', 'PICKING', 'SHIPPED')
             )::int as "confirmedCount",
             count(*) filter (where status = 'CANCELED')::int as "canceledCount",
             coalesce(sum(total) filter (
               where status in ('CONFIRMED', 'RESERVED', 'PICKING', 'SHIPPED')
             ), 0) as total
      from sales_orders
      where organization_id = ${organizationId}
        and confirmed_at::date between ${from}::date and ${to}::date
        and status in ('CONFIRMED', 'RESERVED', 'PICKING', 'SHIPPED', 'CANCELED')
    `),
    database.db.execute<{ day: string; orders: number; total: string }>(sql`
      select to_char(d::date, 'YYYY-MM-DD') as day,
             count(so.id)::int as orders,
             coalesce(sum(so.total), 0) as total
      from generate_series(${from}::date, ${to}::date, interval '1 day') as d
      left join sales_orders so
        on so.organization_id = ${organizationId}
       and so.confirmed_at::date = d::date
       and so.status in ('CONFIRMED', 'RESERVED', 'PICKING', 'SHIPPED')
      group by d
      order by d
    `),
    database.db.execute<{
      sellerUserId: string | null;
      sellerName: string | null;
      orders: number;
      sales: string;
      commissionPercent: string;
    }>(sql`
      select so.seller_user_id as "sellerUserId",
             u.name as "sellerName",
             count(*)::int as orders,
             coalesce(sum(so.total), 0) as sales,
             coalesce(m.commission_percent, 0) as "commissionPercent"
      from sales_orders so
      left join users u on u.id = so.seller_user_id
      left join organization_memberships m
        on m.organization_id = so.organization_id
       and m.user_id = so.seller_user_id
      where so.organization_id = ${organizationId}
        and so.confirmed_at::date between ${from}::date and ${to}::date
        and so.status in ('CONFIRMED', 'RESERVED', 'PICKING', 'SHIPPED')
      group by so.seller_user_id, u.name, m.commission_percent
      order by sales desc, u.name
    `),
  ]);
  const headline = summary.rows[0];
  const total = toDecimal(headline?.total ?? 0);
  const confirmedCount = headline?.confirmedCount ?? 0;
  const ticket = averageTicket(total, confirmedCount);
  return {
    from,
    to,
    confirmedCount,
    canceledCount: headline?.canceledCount ?? 0,
    total: total.toNumber(),
    averageTicket: ticket ? ticket.toNumber() : null,
    byDay: byDay.rows.map((row) => ({
      day: row.day,
      orders: row.orders,
      total: toDecimal(row.total).toNumber(),
    })),
    bySeller: bySeller.rows.map((row) => {
      const sales = toDecimal(row.sales);
      const percent = toDecimal(row.commissionPercent);
      return {
        sellerUserId: row.sellerUserId,
        sellerName: row.sellerName ?? 'Sem vendedor',
        orders: row.orders,
        sales: sales.toNumber(),
        commissionPercent: percent.toNumber(),
        commission: commissionAmount(sales, percent).toNumber(),
      };
    }),
  };
}

export async function loadStockReport(database: DatabaseService, organizationId: string, from: string, to: string) {
  assertReportPeriod(from, to);
  const [products, movements] = await Promise.all([
    database.db.execute<{
      productId: string;
      sku: string;
      name: string;
      minimumStock: string | null;
      quantity: string;
      inbound: string;
      outbound: string;
    }>(sql`
      with movement as (
        select product_id,
               coalesce(sum(quantity) filter (where quantity > 0), 0) as inbound,
               coalesce(sum(-quantity) filter (where quantity < 0), 0) as outbound
        from inventory_movements
        where organization_id = ${organizationId}
          and created_at::date between ${from}::date and ${to}::date
        group by product_id
      ),
      balance as (
        select product_id, coalesce(sum(quantity), 0) as quantity
        from stock_balances
        where organization_id = ${organizationId}
        group by product_id
      )
      select p.id as "productId",
             p.sku,
             p.name,
             p.minimum_stock as "minimumStock",
             coalesce(b.quantity, 0) as quantity,
             coalesce(m.inbound, 0) as inbound,
             coalesce(m.outbound, 0) as outbound
      from products p
      left join balance b on b.product_id = p.id
      left join movement m on m.product_id = p.id
      where p.organization_id = ${organizationId}
        and (
          p.active
          or coalesce(b.quantity, 0) <> 0
          or coalesce(m.inbound, 0) <> 0
          or coalesce(m.outbound, 0) <> 0
        )
      order by p.name
    `),
    database.db.execute<{ type: string; inbound: string; outbound: string }>(sql`
      select type,
             coalesce(sum(quantity) filter (where quantity > 0), 0) as inbound,
             coalesce(sum(-quantity) filter (where quantity < 0), 0) as outbound
      from inventory_movements
      where organization_id = ${organizationId}
        and created_at::date between ${from}::date and ${to}::date
      group by type
      order by type
    `),
  ]);
  const rows = products.rows.map((row) => {
    const inbound = toDecimal(row.inbound);
    const outbound = toDecimal(row.outbound);
    return {
      productId: row.productId,
      sku: row.sku,
      name: row.name,
      minimumStock: row.minimumStock == null ? null : Number(row.minimumStock),
      quantity: Number(row.quantity),
      inbound: inbound.toNumber(),
      outbound: outbound.toNumber(),
      net: inbound.minus(outbound).toNumber(),
    };
  });
  const quantity = rows.reduce((sum, row) => sum.plus(row.quantity), new Decimal(0));
  const inbound = rows.reduce((sum, row) => sum.plus(row.inbound), new Decimal(0));
  const outbound = rows.reduce((sum, row) => sum.plus(row.outbound), new Decimal(0));
  return {
    from,
    to,
    productCount: rows.filter((row) => row.quantity !== 0).length,
    quantity: quantity.toNumber(),
    inbound: inbound.toNumber(),
    outbound: outbound.toNumber(),
    net: inbound.minus(outbound).toNumber(),
    byType: movements.rows.map((row) => ({
      type: row.type,
      inbound: Number(row.inbound),
      outbound: Number(row.outbound),
    })),
    rows,
    belowMinimum: rows
      .filter((row) => row.minimumStock != null && row.quantity < row.minimumStock)
      .map((row) => ({
        productId: row.productId,
        sku: row.sku,
        name: row.name,
        quantity: row.quantity,
        minimumStock: row.minimumStock as number,
      })),
  };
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

const ABC_CHANNELS = [
  { id: 'COUNTER', label: 'Balcão' },
  { id: 'ORDER', label: 'Pedido' },
  { id: 'FIELD', label: 'Externo' },
] as const;

export async function loadAbcReport(
  database: DatabaseService,
  organizationId: string,
  query: {
    from: string;
    to: string;
    warehouseId?: string;
    seller?: string;
    category?: string;
    brand?: string;
    channel?: string;
    metric?: 'value' | 'quantity';
  },
) {
  assertReportPeriod(query.from, query.to);
  const metric = query.metric ?? 'value';
  const warehouseFilter = query.warehouseId ? sql`and so.warehouse_id = ${query.warehouseId}` : sql``;
  const sellerFilter =
    query.seller === 'none'
      ? sql`and so.seller_user_id is null`
      : query.seller
        ? sql`and so.seller_user_id = ${query.seller}`
        : sql``;
  const categoryFilter = query.category
    ? sql`and coalesce(nullif(btrim(p.category), ''), 'Sem categoria') = ${query.category}`
    : sql``;
  const brandFilter = query.brand
    ? sql`and coalesce(nullif(btrim(p.brand), ''), 'Sem marca') = ${query.brand}`
    : sql``;
  const channelFilter = query.channel ? sql`and so.channel = ${query.channel}` : sql``;
  const [sold, warehouses, sellers, categories, brands] = await Promise.all([
    database.db.execute<{
      productId: string;
      sku: string;
      name: string;
      category: string;
      brand: string;
      quantity: string;
      total: string;
    }>(sql`
      select p.id as "productId",
             p.sku,
             p.name,
             coalesce(nullif(btrim(p.category), ''), 'Sem categoria') as category,
             coalesce(nullif(btrim(p.brand), ''), 'Sem marca') as brand,
             coalesce(sum(i.quantity), 0) as quantity,
             coalesce(sum(i.line_total), 0) as total
      from sales_order_items i
      inner join sales_orders so
        on so.organization_id = i.organization_id
       and so.id = i.sales_order_id
      inner join products p
        on p.organization_id = i.organization_id
       and p.id = i.product_id
      where i.organization_id = ${organizationId}
        and so.confirmed_at::date between ${query.from}::date and ${query.to}::date
        and so.status in ('CONFIRMED', 'RESERVED', 'PICKING', 'SHIPPED')
        ${warehouseFilter}
        ${sellerFilter}
        ${categoryFilter}
        ${brandFilter}
        ${channelFilter}
      group by p.id, p.sku, p.name, p.category, p.brand
    `),
    database.db.execute<{ id: string; name: string }>(sql`
      select id, name
      from warehouses
      where organization_id = ${organizationId}
      order by name
    `),
    database.db.execute<{ id: string; name: string }>(sql`
      select u.id, u.name
      from users u
      where u.id in (
        select user_id from organization_memberships where organization_id = ${organizationId}
        union
        select seller_user_id from sales_orders
        where organization_id = ${organizationId} and seller_user_id is not null
      )
      order by u.name
    `),
    database.db.execute<{ category: string }>(sql`
      select distinct coalesce(nullif(btrim(category), ''), 'Sem categoria') as category
      from products
      where organization_id = ${organizationId}
      order by 1
    `),
    database.db.execute<{ brand: string }>(sql`
      select distinct coalesce(nullif(btrim(brand), ''), 'Sem marca') as brand
      from products
      where organization_id = ${organizationId}
      order by 1
    `),
  ]);
  const ranked = sold.rows
    .map((row) => ({
      productId: row.productId,
      sku: row.sku,
      name: row.name,
      category: row.category,
      brand: row.brand,
      quantity: toDecimal(row.quantity),
      total: toDecimal(row.total),
    }))
    .sort((left, right) => {
      const amount = metric === 'quantity' ? 'quantity' : 'total';
      const difference = right[amount].comparedTo(left[amount]);
      return difference === 0 ? left.name.localeCompare(right.name, 'pt-BR') : difference;
    });
  const classified = classifyAbc(ranked.map((row) => (metric === 'quantity' ? row.quantity : row.total)));
  const rows = ranked.map((row, index) => ({
    productId: row.productId,
    sku: row.sku,
    name: row.name,
    category: row.category,
    brand: row.brand,
    quantity: quantityDecimal(row.quantity).toNumber(),
    total: money(row.total).toNumber(),
    share: classified[index]!.share,
    cumulative: classified[index]!.cumulative,
    class: classified[index]!.className,
  }));
  const quantity = ranked.reduce((sum, row) => sum.plus(row.quantity), new Decimal(0));
  const total = ranked.reduce((sum, row) => sum.plus(row.total), new Decimal(0));
  const base = metric === 'quantity' ? quantity : total;
  return {
    from: query.from,
    to: query.to,
    metric,
    warehouseId: query.warehouseId ?? null,
    seller: query.seller ?? null,
    category: query.category ?? null,
    brand: query.brand ?? null,
    channel: query.channel ?? null,
    productCount: rows.length,
    quantity: quantityDecimal(quantity).toNumber(),
    total: money(total).toNumber(),
    classes: (['A', 'B', 'C'] as const).map((name) => {
      const group = rows.filter((row) => row.class === name);
      const classQuantity = group.reduce((sum, row) => sum.plus(row.quantity), new Decimal(0));
      const classTotal = group.reduce((sum, row) => sum.plus(row.total), new Decimal(0));
      const part = metric === 'quantity' ? classQuantity : classTotal;
      const share = base.isZero() ? new Decimal(0) : part.div(base).times(100);
      return {
        class: name,
        products: group.length,
        quantity: quantityDecimal(classQuantity).toNumber(),
        total: money(classTotal).toNumber(),
        share: share.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber(),
      };
    }),
    rows,
    options: {
      warehouses: warehouses.rows,
      sellers: sellers.rows,
      categories: categories.rows.map((row) => row.category),
      brands: brands.rows.map((row) => row.brand),
      channels: ABC_CHANNELS,
    },
  };
}
