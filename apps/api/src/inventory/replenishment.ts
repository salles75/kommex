import Decimal from 'decimal.js';
import { and, eq, gte, inArray, sql } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service';
import { salesOrderItems, salesOrders } from '../database/schema';

export const SALES_LOOKBACK_DAYS = 30;
export const DEFAULT_COVERAGE_DAYS = 14;
export const REPLENISHMENT_SAFETY_FACTOR = 1.15;

export type MinimumStockMode = 'AUTOMATIC' | 'MANUAL';
export type MinimumStockSource = 'AUTOMATIC' | 'MANUAL' | 'NONE';

export function computeSuggestedMinimum(input: {
  quantitySold: number;
  lookbackDays?: number;
  coverageDays?: number | null;
}): number {
  const lookback =
    input.lookbackDays && input.lookbackDays > 0 ? input.lookbackDays : SALES_LOOKBACK_DAYS;
  const coverage =
    input.coverageDays && input.coverageDays > 0 ? input.coverageDays : DEFAULT_COVERAGE_DAYS;
  if (input.quantitySold <= 0) {
    return 0;
  }
  return new Decimal(input.quantitySold)
    .div(lookback)
    .mul(coverage)
    .mul(REPLENISHMENT_SAFETY_FACTOR)
    .toDecimalPlaces(0, Decimal.ROUND_CEIL)
    .toNumber();
}

export function resolveMinimumStockMode(input: {
  minimumStockMode?: MinimumStockMode | null;
  minimumStock?: number | null;
  existingMode?: MinimumStockMode;
}): MinimumStockMode {
  if (input.minimumStockMode) {
    return input.minimumStockMode;
  }
  if (input.minimumStock != null) {
    return 'MANUAL';
  }
  return input.existingMode ?? 'AUTOMATIC';
}

export function resolveEffectiveMinimum(input: {
  trackStock: boolean;
  kind: string;
  mode: MinimumStockMode;
  manualMinimum: number | null;
  suggestedMinimum: number;
}): { effective: number | null; source: MinimumStockSource } {
  if (!input.trackStock || input.kind === 'SERVICE') {
    return { effective: null, source: 'NONE' };
  }
  if (input.mode === 'MANUAL') {
    return { effective: input.manualMinimum, source: 'MANUAL' };
  }
  if (input.suggestedMinimum <= 0) {
    return { effective: null, source: 'AUTOMATIC' };
  }
  return { effective: input.suggestedMinimum, source: 'AUTOMATIC' };
}

export async function loadSalesVelocity(
  db: Pick<DatabaseService['db'], 'select'>,
  organizationId: string,
  productIds: string[],
  lookbackDays = SALES_LOOKBACK_DAYS,
): Promise<Map<string, number>> {
  const result = new Map<string, number>();
  if (!productIds.length) {
    return result;
  }
  const since = new Date(Date.now() - lookbackDays * 24 * 60 * 60 * 1000);
  const rows = await db
    .select({
      productId: salesOrderItems.productId,
      quantitySold: sql<string>`coalesce(sum(${salesOrderItems.quantity}), 0)`,
    })
    .from(salesOrderItems)
    .innerJoin(
      salesOrders,
      and(
        eq(salesOrders.organizationId, salesOrderItems.organizationId),
        eq(salesOrders.id, salesOrderItems.salesOrderId),
      ),
    )
    .where(
      and(
        eq(salesOrderItems.organizationId, organizationId),
        inArray(salesOrderItems.productId, productIds),
        inArray(salesOrders.status, ['CONFIRMED', 'RESERVED', 'PICKING', 'SHIPPED']),
        gte(salesOrders.confirmedAt, since),
      ),
    )
    .groupBy(salesOrderItems.productId);

  for (const row of rows) {
    result.set(row.productId, Number(row.quantitySold));
  }
  return result;
}
