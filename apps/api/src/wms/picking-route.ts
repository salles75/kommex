import { and, eq, gt, inArray } from 'drizzle-orm';
import { products, stockBalances, stockPositions, warehouseLocations } from '../database/schema';
import { compareExpiry } from '../inventory/fefo';
import type { AppTransaction } from '../inventory/inventory.ledger';
import { allocatePickingLines, type PickLine } from './allocate-pick';

export function compareLocationCodes(left: string | null, right: string | null): number {
  if (left && right) return left.localeCompare(right, 'pt-BR', { numeric: true });
  if (left) return -1;
  if (right) return 1;
  return 0;
}

export function orderPickingStops<
  T extends {
    locationCode: string | null;
    expiresOn?: string | null;
    sortWeight?: number | null;
  },
>(stops: T[]): T[] {
  return [...stops].sort((left, right) => {
    const location = compareLocationCodes(left.locationCode, right.locationCode);
    if (location !== 0) return location;
    const expiry = compareExpiry(left.expiresOn ?? null, right.expiresOn ?? null);
    if (expiry !== 0) return expiry;
    return (right.sortWeight ?? 0) - (left.sortWeight ?? 0);
  });
}

export async function pickingLocationsForProducts(
  tx: AppTransaction,
  organizationId: string,
  warehouseId: string,
  productIds: string[],
): Promise<Map<string, string>> {
  if (productIds.length === 0) return new Map();
  const rows = await tx
    .select({
      productId: stockBalances.productId,
      locationId: stockBalances.locationId,
    })
    .from(stockBalances)
    .where(
      and(
        eq(stockBalances.organizationId, organizationId),
        eq(stockBalances.warehouseId, warehouseId),
        inArray(stockBalances.productId, productIds),
      ),
    );
  const locations = new Map<string, string>();
  for (const row of rows) {
    if (row.locationId) locations.set(row.productId, row.locationId);
  }
  return locations;
}

export async function buildPickingLines(
  tx: AppTransaction,
  organizationId: string,
  warehouseId: string,
  items: Array<{ productId: string; quantity: string; sku: string | null; ean: string | null }>,
): Promise<PickLine[]> {
  if (items.length === 0) return [];
  const productIds = items.map((item) => item.productId);
  const [sources, homes, weights] = await Promise.all([
    tx
      .select({
        productId: stockPositions.productId,
        locationId: stockPositions.locationId,
        locationCode: warehouseLocations.code,
        lotCode: stockPositions.lotCode,
        expiresOn: stockPositions.expiresOn,
        quantity: stockPositions.quantity,
        receivedAt: stockPositions.receivedAt,
      })
      .from(stockPositions)
      .innerJoin(
        warehouseLocations,
        and(
          eq(warehouseLocations.organizationId, stockPositions.organizationId),
          eq(warehouseLocations.id, stockPositions.locationId),
        ),
      )
      .where(
        and(
          eq(stockPositions.organizationId, organizationId),
          eq(stockPositions.warehouseId, warehouseId),
          inArray(stockPositions.productId, productIds),
          gt(stockPositions.quantity, '0'),
        ),
      ),
    tx
      .select({
        productId: stockBalances.productId,
        locationId: stockBalances.locationId,
        locationCode: warehouseLocations.code,
      })
      .from(stockBalances)
      .leftJoin(
        warehouseLocations,
        and(
          eq(warehouseLocations.organizationId, stockBalances.organizationId),
          eq(warehouseLocations.id, stockBalances.locationId),
        ),
      )
      .where(
        and(
          eq(stockBalances.organizationId, organizationId),
          eq(stockBalances.warehouseId, warehouseId),
          inArray(stockBalances.productId, productIds),
        ),
      ),
    tx
      .select({ id: products.id, grossWeight: products.grossWeight })
      .from(products)
      .where(and(eq(products.organizationId, organizationId), inArray(products.id, productIds))),
  ]);
  const homeByProduct = new Map(homes.map((home) => [home.productId, home]));
  const weightByProduct = new Map(weights.map((product) => [product.id, product.grossWeight]));
  const allocated = allocatePickingLines(
    items.map((item) => {
      const home = homeByProduct.get(item.productId);
      return {
        productId: item.productId,
        quantity: item.quantity,
        sku: item.sku,
        ean: item.ean,
        grossWeight: weightByProduct.get(item.productId) ?? null,
        fallbackLocationId: home?.locationId ?? null,
        fallbackLocationCode: home?.locationCode ?? null,
      };
    }),
    sources,
  );
  return orderPickingStops(
    allocated.map((line) => ({
      ...line,
      sortWeight: (line.grossWeight ?? 0) * Number(line.quantity),
    })),
  ).map(({ sortWeight: _sortWeight, ...line }) => line);
}

export function choosePickingLine<
  T extends {
    locationCode: string | null;
    expiresOn?: string | null;
    pickedQuantity: string;
    requestedQuantity: string;
    checkedQuantity: string;
  },
>(lines: T[], scannedCode: string, mode: 'pick' | 'check'): T | undefined {
  const scoped = lines.some((line) => line.locationCode === scannedCode)
    ? lines.filter((line) => line.locationCode === scannedCode)
    : lines;
  const ordered = orderPickingStops(scoped);
  const open = ordered.find((line) => {
    const picked = Number(line.pickedQuantity);
    const requested = Number(line.requestedQuantity);
    const checked = Number(line.checkedQuantity);
    return mode === 'pick' ? picked < requested : checked < picked;
  });
  return open ?? ordered[0];
}
