import { HttpStatus } from '@nestjs/common';
import Decimal from 'decimal.js';
import { and, eq, sql } from 'drizzle-orm';
import { DomainError } from '../common/http';
import { toDecimal } from '../common/numeric';
import { DatabaseService } from '../database/database.service';
import { inventoryMovements, movementType, stockBalances, stockPositions } from '../database/schema';
import { queueMarketplaceStock } from '../marketplace/stock-outbox';
import { compareExpiry } from './fefo';

export type AppTransaction = Parameters<Parameters<DatabaseService['db']['transaction']>[0]>[0];
export const INSUFFICIENT_STOCK = 'https://kommex.local/problems/insufficient-stock';

type MovementType = (typeof movementType.enumValues)[number];

function insufficientStock(productId?: string): never {
  throw new DomainError(
    productId ? `Insufficient stock for product ${productId}` : 'Insufficient stock',
    HttpStatus.CONFLICT,
    INSUFFICIENT_STOCK,
    'INSUFFICIENT_STOCK',
  );
}

export async function lockActiveWarehouse(
  tx: AppTransaction,
  organizationId: string,
  warehouseId: string,
): Promise<void> {
  const locked = await tx.execute(sql`
    select id from warehouses
    where organization_id = ${organizationId} and id = ${warehouseId} and active = true
    for update
  `);
  if (locked.rowCount !== 1) {
    throw new DomainError('Warehouse not found', HttpStatus.NOT_FOUND);
  }
}

interface StockState {
  quantity: Decimal;
  reservedQuantity: Decimal;
}

async function lockBalance(
  tx: AppTransaction,
  organizationId: string,
  warehouseId: string,
  productId: string,
): Promise<StockState> {
  const [balance] = await tx
    .select({
      quantity: stockBalances.quantity,
      reservedQuantity: stockBalances.reservedQuantity,
    })
    .from(stockBalances)
    .where(
      and(
        eq(stockBalances.organizationId, organizationId),
        eq(stockBalances.warehouseId, warehouseId),
        eq(stockBalances.productId, productId),
      ),
    )
    .for('update');
  return {
    quantity: toDecimal(balance?.quantity ?? 0),
    reservedQuantity: toDecimal(balance?.reservedQuantity ?? 0),
  };
}

async function writeBalance(
  tx: AppTransaction,
  organizationId: string,
  warehouseId: string,
  productId: string,
  quantity: Decimal,
  reservedQuantity: Decimal,
): Promise<void> {
  await tx
    .insert(stockBalances)
    .values({
      organizationId,
      warehouseId,
      productId,
      quantity: quantity.toFixed(4),
      reservedQuantity: reservedQuantity.toFixed(4),
    })
    .onConflictDoUpdate({
      target: [stockBalances.organizationId, stockBalances.warehouseId, stockBalances.productId],
      set: {
        quantity: quantity.toFixed(4),
        reservedQuantity: reservedQuantity.toFixed(4),
        updatedAt: new Date(),
      },
    });
  await queueMarketplaceStock(tx, organizationId, productId);
}

export async function applyOnHandDelta(
  tx: AppTransaction,
  input: {
    organizationId: string;
    warehouseId: string;
    productId: string;
    delta: Decimal.Value;
    locationId?: string | null;
    lotCode?: string | null;
    expiresOn?: string | null;
  },
): Promise<void> {
  const delta = toDecimal(input.delta);
  const state = await lockBalance(tx, input.organizationId, input.warehouseId, input.productId);
  const nextQuantity = state.quantity.plus(delta);
  if (nextQuantity.isNegative() || nextQuantity.lessThan(state.reservedQuantity)) {
    insufficientStock(input.productId);
  }
  await writeBalance(
    tx,
    input.organizationId,
    input.warehouseId,
    input.productId,
    nextQuantity,
    state.reservedQuantity,
  );
  await reflectStockPositions(tx, { ...input, delta });
}

export async function reserveStock(
  tx: AppTransaction,
  input: {
    organizationId: string;
    warehouseId: string;
    productId: string;
    quantity: Decimal.Value;
  },
): Promise<void> {
  const quantity = toDecimal(input.quantity);
  const state = await lockBalance(tx, input.organizationId, input.warehouseId, input.productId);
  if (state.quantity.minus(state.reservedQuantity).lessThan(quantity)) {
    insufficientStock(input.productId);
  }
  await writeBalance(
    tx,
    input.organizationId,
    input.warehouseId,
    input.productId,
    state.quantity,
    state.reservedQuantity.plus(quantity),
  );
}

export async function releaseReservation(
  tx: AppTransaction,
  input: {
    organizationId: string;
    warehouseId: string;
    productId: string;
    quantity: Decimal.Value;
  },
): Promise<void> {
  const quantity = toDecimal(input.quantity);
  const state = await lockBalance(tx, input.organizationId, input.warehouseId, input.productId);
  const nextReserved = state.reservedQuantity.minus(quantity);
  if (nextReserved.isNegative()) {
    throw new DomainError(
      `Reservation release exceeds reserved quantity for product ${input.productId}`,
      HttpStatus.CONFLICT,
      INSUFFICIENT_STOCK,
    );
  }
  await writeBalance(
    tx,
    input.organizationId,
    input.warehouseId,
    input.productId,
    state.quantity,
    nextReserved,
  );
}

export async function consumeReservation(
  tx: AppTransaction,
  input: {
    organizationId: string;
    warehouseId: string;
    productId: string;
    quantity: Decimal.Value;
    locationId?: string | null;
    lotCode?: string | null;
    expiresOn?: string | null;
  },
): Promise<void> {
  const quantity = toDecimal(input.quantity);
  const state = await lockBalance(tx, input.organizationId, input.warehouseId, input.productId);
  const nextQuantity = state.quantity.minus(quantity);
  const nextReserved = state.reservedQuantity.minus(quantity);
  if (nextQuantity.isNegative() || nextReserved.isNegative()) {
    insufficientStock(input.productId);
  }
  await writeBalance(
    tx,
    input.organizationId,
    input.warehouseId,
    input.productId,
    nextQuantity,
    nextReserved,
  );
  await reflectStockPositions(tx, { ...input, delta: quantity.negated() });
}

export async function recordMovement(
  tx: AppTransaction,
  input: {
    organizationId: string;
    warehouseId: string;
    productId: string;
    locationId?: string | null;
    lotCode?: string | null;
    expiresOn?: string | null;
    type: MovementType;
    quantity: Decimal.Value;
    idempotencyKey: string;
    reason: string;
    referenceId?: string;
    createdBy: string;
  },
): Promise<void> {
  await tx.insert(inventoryMovements).values({
    organizationId: input.organizationId,
    warehouseId: input.warehouseId,
    productId: input.productId,
    locationId: input.locationId,
    lotCode: normalizeLot(input.lotCode) || null,
    expiresOn: input.expiresOn ?? null,
    type: input.type,
    quantity: toDecimal(input.quantity).toFixed(4),
    idempotencyKey: input.idempotencyKey,
    reason: input.reason,
    referenceId: input.referenceId,
    createdBy: input.createdBy,
  });
}

export async function assignStockLocation(
  tx: AppTransaction,
  input: {
    organizationId: string;
    warehouseId: string;
    productId: string;
    locationId: string;
    overwrite?: boolean;
  },
): Promise<void> {
  await tx
    .update(stockBalances)
    .set({
      locationId: input.overwrite
        ? input.locationId
        : sql`coalesce(${stockBalances.locationId}, ${input.locationId}::uuid)`,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(stockBalances.organizationId, input.organizationId),
        eq(stockBalances.warehouseId, input.warehouseId),
        eq(stockBalances.productId, input.productId),
      ),
    );
}

function normalizeLot(lotCode?: string | null): string {
  return lotCode?.trim() ?? '';
}

async function reflectStockPositions(
  tx: AppTransaction,
  input: {
    organizationId: string;
    warehouseId: string;
    productId: string;
    delta: Decimal;
    locationId?: string | null;
    lotCode?: string | null;
    expiresOn?: string | null;
  },
): Promise<void> {
  if (input.delta.isZero()) return;
  if (input.locationId) {
    await applyPositionDelta(tx, { ...input, locationId: input.locationId });
    return;
  }
  if (input.delta.isNegative()) {
    await consumePositionsFefo(tx, {
      organizationId: input.organizationId,
      warehouseId: input.warehouseId,
      productId: input.productId,
      quantity: input.delta.abs(),
    });
  }
}

export async function applyPositionDelta(
  tx: AppTransaction,
  input: {
    organizationId: string;
    warehouseId: string;
    productId: string;
    locationId: string;
    lotCode?: string | null;
    expiresOn?: string | null;
    delta: Decimal.Value;
  },
): Promise<void> {
  const lotCode = normalizeLot(input.lotCode);
  const delta = toDecimal(input.delta);
  const where = and(
    eq(stockPositions.organizationId, input.organizationId),
    eq(stockPositions.warehouseId, input.warehouseId),
    eq(stockPositions.productId, input.productId),
    eq(stockPositions.locationId, input.locationId),
    eq(stockPositions.lotCode, lotCode),
  );
  const [current] = await tx
    .select({ quantity: stockPositions.quantity })
    .from(stockPositions)
    .where(where)
    .for('update');
  const next = toDecimal(current?.quantity ?? 0).plus(delta);
  if (next.isNegative()) insufficientStock(input.productId);
  if (next.isZero()) {
    if (current) await tx.delete(stockPositions).where(where);
    return;
  }
  await tx
    .insert(stockPositions)
    .values({
      organizationId: input.organizationId,
      warehouseId: input.warehouseId,
      productId: input.productId,
      locationId: input.locationId,
      lotCode,
      expiresOn: input.expiresOn ?? null,
      quantity: next.toFixed(4),
    })
    .onConflictDoUpdate({
      target: [
        stockPositions.organizationId,
        stockPositions.warehouseId,
        stockPositions.productId,
        stockPositions.locationId,
        stockPositions.lotCode,
      ],
      set: {
        quantity: next.toFixed(4),
        expiresOn: input.expiresOn ?? sql`${stockPositions.expiresOn}`,
        updatedAt: new Date(),
      },
    });
}

async function consumePositionsFefo(
  tx: AppTransaction,
  input: {
    organizationId: string;
    warehouseId: string;
    productId: string;
    quantity: Decimal;
  },
): Promise<void> {
  const rows = await tx
    .select({
      locationId: stockPositions.locationId,
      lotCode: stockPositions.lotCode,
      expiresOn: stockPositions.expiresOn,
      quantity: stockPositions.quantity,
      receivedAt: stockPositions.receivedAt,
    })
    .from(stockPositions)
    .where(
      and(
        eq(stockPositions.organizationId, input.organizationId),
        eq(stockPositions.warehouseId, input.warehouseId),
        eq(stockPositions.productId, input.productId),
      ),
    )
    .for('update');
  const ordered = [...rows].sort((left, right) => {
    const expiry = compareExpiry(left.expiresOn, right.expiresOn);
    if (expiry !== 0) return expiry;
    return left.receivedAt.getTime() - right.receivedAt.getTime();
  });
  let remaining = input.quantity;
  for (const row of ordered) {
    if (remaining.lessThanOrEqualTo(0)) break;
    const take = Decimal.min(toDecimal(row.quantity), remaining);
    if (take.lessThanOrEqualTo(0)) continue;
    await applyPositionDelta(tx, {
      organizationId: input.organizationId,
      warehouseId: input.warehouseId,
      productId: input.productId,
      locationId: row.locationId,
      lotCode: row.lotCode,
      delta: take.negated(),
    });
    remaining = remaining.minus(take);
  }
}
