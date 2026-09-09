import { HttpStatus } from '@nestjs/common';
import Decimal from 'decimal.js';
import { and, eq, sql } from 'drizzle-orm';
import { DomainError } from '../common/http';
import { toDecimal } from '../common/numeric';
import { DatabaseService } from '../database/database.service';
import { inventoryMovements, movementType, stockBalances } from '../database/schema';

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
}

export async function applyOnHandDelta(
  tx: AppTransaction,
  input: {
    organizationId: string;
    warehouseId: string;
    productId: string;
    delta: Decimal.Value;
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
}

export async function recordMovement(
  tx: AppTransaction,
  input: {
    organizationId: string;
    warehouseId: string;
    productId: string;
    locationId?: string | null;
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
