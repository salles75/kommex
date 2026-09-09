import { HttpStatus } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { DomainError } from '../common/http';
import { effectiveMaxDiscountPercent } from './sale-price';
import { customers, priceListItems, priceLists, products } from '../database/schema';
import type { AppTransaction } from '../inventory/inventory.ledger';

export interface ResolvePriceInput {
  productId: string;
  customerId?: string;
  priceListId?: string;
}

export interface ResolvedPrice {
  productId: string;
  unitPrice: number;
  minimumPrice: number | null;
  maxDiscountPercent: number;
  source: 'PRICE_LIST' | 'PRODUCT';
  priceListId: string | null;
  priceListName: string | null;
}

interface PriceListCandidate {
  id: string;
  name: string;
  status: 'ACTIVE' | 'INACTIVE';
  validFrom: string | null;
  validTo: string | null;
  maxDiscountPercent: string | null;
}

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function isListEffective(list: PriceListCandidate, today: string): boolean {
  if (list.status !== 'ACTIVE') return false;
  if (list.validFrom && list.validFrom > today) return false;
  if (list.validTo && list.validTo < today) return false;
  return true;
}

async function loadList(
  tx: AppTransaction,
  organizationId: string,
  priceListId: string,
): Promise<PriceListCandidate | undefined> {
  return tx.query.priceLists.findFirst({
    columns: {
      id: true,
      name: true,
      status: true,
      validFrom: true,
      validTo: true,
      maxDiscountPercent: true,
    },
    where: and(eq(priceLists.organizationId, organizationId), eq(priceLists.id, priceListId)),
  });
}

async function itemPrice(
  tx: AppTransaction,
  organizationId: string,
  priceListId: string,
  productId: string,
): Promise<string | undefined> {
  const item = await tx.query.priceListItems.findFirst({
    columns: { price: true },
    where: and(
      eq(priceListItems.organizationId, organizationId),
      eq(priceListItems.priceListId, priceListId),
      eq(priceListItems.productId, productId),
    ),
  });
  return item?.price;
}

export async function resolveUnitPrice(
  tx: AppTransaction,
  organizationId: string,
  input: ResolvePriceInput,
): Promise<ResolvedPrice> {
  const product = await tx.query.products.findFirst({
    columns: { id: true, price: true, minimumPrice: true, maxDiscountPercent: true, active: true },
    where: and(eq(products.organizationId, organizationId), eq(products.id, input.productId)),
  });
  if (!product || !product.active) {
    throw new DomainError('Product not found', HttpStatus.NOT_FOUND);
  }

  const today = todayIsoDate();
  const candidates: PriceListCandidate[] = [];

  if (input.priceListId) {
    const explicit = await loadList(tx, organizationId, input.priceListId);
    if (!explicit) {
      throw new DomainError('Price list not found', HttpStatus.NOT_FOUND);
    }
    candidates.push(explicit);
  }

  if (input.customerId) {
    const customer = await tx.query.customers.findFirst({
      columns: { priceListId: true },
      where: and(eq(customers.organizationId, organizationId), eq(customers.id, input.customerId)),
    });
    if (!customer) {
      throw new DomainError('Customer not found', HttpStatus.NOT_FOUND);
    }
    if (customer.priceListId && customer.priceListId !== input.priceListId) {
      const assigned = await loadList(tx, organizationId, customer.priceListId);
      if (assigned) candidates.push(assigned);
    }
  }

  const defaultList = await tx.query.priceLists.findFirst({
    columns: {
      id: true,
      name: true,
      status: true,
      validFrom: true,
      validTo: true,
      maxDiscountPercent: true,
    },
    where: and(eq(priceLists.organizationId, organizationId), eq(priceLists.isDefault, true)),
  });
  if (defaultList && !candidates.some((list) => list.id === defaultList.id)) {
    candidates.push(defaultList);
  }

  for (const list of candidates) {
    if (!isListEffective(list, today)) continue;
    const price = await itemPrice(tx, organizationId, list.id, input.productId);
    if (price == null) continue;
    return {
      productId: product.id,
      unitPrice: Number(price),
      minimumPrice: product.minimumPrice === null ? null : Number(product.minimumPrice),
      maxDiscountPercent: Number(
        effectiveMaxDiscountPercent(list.maxDiscountPercent, product.maxDiscountPercent),
      ),
      source: 'PRICE_LIST',
      priceListId: list.id,
      priceListName: list.name,
    };
  }

  return {
    productId: product.id,
    unitPrice: Number(product.price),
    minimumPrice: product.minimumPrice === null ? null : Number(product.minimumPrice),
    maxDiscountPercent: Number(effectiveMaxDiscountPercent(null, product.maxDiscountPercent)),
    source: 'PRODUCT',
    priceListId: null,
    priceListName: null,
  };
}

export async function requirePriceList(
  tx: AppTransaction,
  organizationId: string,
  priceListId: string,
) {
  const list = await tx.query.priceLists.findFirst({
    where: and(eq(priceLists.organizationId, organizationId), eq(priceLists.id, priceListId)),
  });
  if (!list) {
    throw new DomainError('Price list not found', HttpStatus.NOT_FOUND);
  }
  return list;
}
