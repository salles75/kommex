import type { CreateSalesOrderRequest, UpdateSalesOrderRequest } from '@kommex/contracts';
import { HttpStatus } from '@nestjs/common';
import Decimal from 'decimal.js';
import { and, eq, inArray } from 'drizzle-orm';

import { DomainError } from '../common/http';
import { databaseDecimal, money, quantityDecimal, unitDecimal } from '../common/numeric';
import { productPackages, products } from '../database/schema';
import type { AuthenticatedUser } from '../identity/identity.module';
import { can } from '../identity/permissions';
import type { AppTransaction } from '../inventory/inventory.ledger';
import { resolveUnitPrice } from '../pricing/price-resolve';
import { decideSaleUnitPrice, quoteSaleUnitPrice } from '../pricing/sale-price';

type DraftInput = CreateSalesOrderRequest | UpdateSalesOrderRequest;

export async function buildSalesDraft(
  tx: AppTransaction,
  principal: AuthenticatedUser,
  input: DraftInput,
) {
  const productIds = input.items.map((item) => item.productId);
  if (new Set(productIds).size !== productIds.length) {
    throw new DomainError('Each product may appear only once in an order');
  }
  const selectedProducts = await tx
    .select({
      id: products.id,
      trackStock: products.trackStock,
    })
    .from(products)
    .where(
      and(
        eq(products.organizationId, principal.organizationId),
        eq(products.active, true),
        inArray(products.id, productIds),
      ),
    );
  if (selectedProducts.length !== productIds.length) {
    throw new DomainError('One or more products were not found', HttpStatus.NOT_FOUND);
  }
  const productById = new Map(selectedProducts.map((product) => [product.id, product]));
  const lines = [];
  const authorizedDiscounts: Array<{
    productId: string;
    listUnitPrice: string;
    unitPrice: string;
    discountPercent: string;
  }> = [];
  let snapshotPriceListId: string | null = input.priceListId ?? null;

  for (const item of input.items) {
    let quantity = new Decimal(databaseDecimal(item.quantity, 'quantity'));
    let packageId: string | null = null;
    let packageQuantity: string | null = null;
    if (item.packageId) {
      const pack = await tx.query.productPackages.findFirst({
        where: and(
          eq(productPackages.organizationId, principal.organizationId),
          eq(productPackages.id, item.packageId),
        ),
      });
      if (!pack || pack.productId !== item.productId) {
        throw new DomainError('Package not found', HttpStatus.NOT_FOUND);
      }
      packageId = pack.id;
      packageQuantity = quantity.toFixed(4);
      quantity = quantityDecimal(quantity.mul(pack.factor));
    }
    const resolved = await resolveUnitPrice(tx, principal.organizationId, {
      productId: item.productId,
      customerId: input.customerId,
      priceListId: input.priceListId,
      quantity,
    });
    const canOverrideDiscount = can(principal, 'pricing.discount.override');
    if (item.unitPrice != null) {
      decideSaleUnitPrice({
        canOverrideDiscount,
        resolvedUnitPrice: resolved.unitPrice,
        requestedUnitPrice: item.unitPrice,
        minimumPrice: resolved.minimumPrice,
        maxDiscountPercent: resolved.maxDiscountPercent,
        productId: item.productId,
      });
    }
    const quoted = quoteSaleUnitPrice({
      catalogUnitPrice: resolved.unitPrice,
      requestedUnitPrice: item.unitPrice,
      itemPercent: item.discountPercent,
      orderPercent: input.discountPercent,
      maxDiscountPercent: resolved.maxDiscountPercent,
      minimumPrice: resolved.minimumPrice,
      canOverrideDiscount,
    });
    const priced = decideSaleUnitPrice({
      canOverrideDiscount,
      resolvedUnitPrice: resolved.unitPrice,
      requestedUnitPrice: quoted.unitPrice,
      minimumPrice: resolved.minimumPrice,
      maxDiscountPercent: resolved.maxDiscountPercent,
      productId: item.productId,
    });
    if (priced.authorizedOverride) {
      authorizedDiscounts.push({
        productId: item.productId,
        listUnitPrice: priced.listUnitPrice.toFixed(4),
        unitPrice: priced.unitPrice.toFixed(4),
        discountPercent: priced.discountPercent.toFixed(4),
      });
    }
    if (!snapshotPriceListId && resolved.priceListId) snapshotPriceListId = resolved.priceListId;
    const lineTotal = money(unitDecimal(priced.unitPrice).mul(quantity));
    const discountAmount = money(
      Decimal.max(priced.listUnitPrice.minus(priced.unitPrice), 0).mul(quantity),
    );
    lines.push({
      productId: item.productId,
      quantity: quantity.toFixed(4),
      unitPrice: unitDecimal(priced.unitPrice).toFixed(4),
      listUnitPrice: unitDecimal(priced.listUnitPrice).toFixed(4),
      discountAmount: discountAmount.toFixed(2),
      packageId,
      packageQuantity,
      lineTotal: lineTotal.toFixed(2),
      trackStock: productById.get(item.productId)!.trackStock,
    });
  }
  const freight = money(input.freightAmount ?? 0);
  const total = money(
    lines.reduce((sum, line) => sum.plus(line.lineTotal), new Decimal(0)).plus(freight),
  );
  if (total.greaterThan('999999999999999.9999')) {
    throw new DomainError('Order total exceeds the supported monetary limit');
  }
  return { lines, authorizedDiscounts, snapshotPriceListId, freight, total };
}
