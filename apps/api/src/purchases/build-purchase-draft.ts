import { HttpStatus } from '@nestjs/common';
import type { CreatePurchaseOrderRequest, UpdatePurchaseOrderRequest } from '@kommex/contracts';
import Decimal from 'decimal.js';
import { and, eq, inArray } from 'drizzle-orm';

import { DomainError } from '../common/http';
import { databaseDecimal, money } from '../common/numeric';
import { products, suppliers, warehouses } from '../database/schema';
import type { AppTransaction } from '../inventory/inventory.ledger';

const MAX_NUMERIC = new Decimal('999999999999999.9999');
type DraftInput = CreatePurchaseOrderRequest | UpdatePurchaseOrderRequest;

export async function buildPurchaseDraft(
  tx: AppTransaction,
  organizationId: string,
  input: DraftInput,
) {
  const [supplier, warehouse] = await Promise.all([
    tx.query.suppliers.findFirst({
      where: and(eq(suppliers.organizationId, organizationId), eq(suppliers.id, input.supplierId)),
    }),
    tx.query.warehouses.findFirst({
      where: and(
        eq(warehouses.organizationId, organizationId),
        eq(warehouses.id, input.warehouseId),
      ),
    }),
  ]);
  if (!supplier) throw new DomainError('Supplier not found', HttpStatus.NOT_FOUND);
  if (supplier.status !== 'ACTIVE') {
    throw new DomainError('Supplier must be active', HttpStatus.CONFLICT);
  }
  if (!warehouse) throw new DomainError('Warehouse not found', HttpStatus.NOT_FOUND);
  if (!warehouse.active) throw new DomainError('Warehouse must be active', HttpStatus.CONFLICT);

  const productIds = input.items.map((item) => item.productId);
  if (new Set(productIds).size !== productIds.length) {
    throw new DomainError('Each product may appear only once in an order');
  }
  const selectedProducts = await tx
    .select({ id: products.id, kind: products.kind, status: products.status })
    .from(products)
    .where(and(eq(products.organizationId, organizationId), inArray(products.id, productIds)));
  if (selectedProducts.length !== productIds.length) {
    throw new DomainError('One or more products were not found', HttpStatus.NOT_FOUND);
  }
  if (selectedProducts.some((product) => product.status !== 'ACTIVE')) {
    throw new DomainError('All products must be active', HttpStatus.CONFLICT);
  }
  if (selectedProducts.some((product) => product.kind === 'SERVICE')) {
    throw new DomainError('Service items cannot be purchased');
  }

  const lines = input.items.map((item) => {
    const quantity = databaseDecimal(item.quantity, 'quantity');
    const unitCost = databaseDecimal(item.unitCost, 'unitCost');
    const lineTotal = money(new Decimal(quantity).mul(unitCost));
    if (lineTotal.greaterThan(MAX_NUMERIC)) {
      throw new DomainError('lineTotal exceeds the supported monetary limit');
    }
    return {
      productId: item.productId,
      quantity,
      unitCost,
      lineTotal: lineTotal.toFixed(2),
      lotCode: item.lotCode?.trim() || null,
      expiresOn: item.expiresOn ?? null,
    };
  });
  const total = money(lines.reduce((sum, line) => sum.plus(line.lineTotal), new Decimal(0)));
  if (total.greaterThan(MAX_NUMERIC)) {
    throw new DomainError('Purchase order total exceeds the supported monetary limit');
  }
  return { lines, total };
}
