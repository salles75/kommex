import { parseLocalizedDecimal } from './form-utils';

export function parsePercent(value: string): number {
  const parsed = parseLocalizedDecimal(value);
  if (parsed == null || parsed <= 0) return 0;
  return Math.min(parsed, 100);
}

export function discountCap(
  listMax: number | null | undefined,
  productMax: number | null | undefined,
): number {
  if (listMax != null && Number.isFinite(listMax)) return clampCap(listMax);
  if (productMax != null && Number.isFinite(productMax)) return clampCap(productMax);
  return 0;
}

export function appliedDiscountPercent(
  itemPercent: number,
  orderPercent: number,
  cap: number,
): number {
  const item = Math.min(Math.max(itemPercent, 0), 100);
  const order = Math.min(Math.max(orderPercent, 0), 100);
  const limit = clampCap(cap);
  const combined = (1 - (1 - item / 100) * (1 - order / 100)) * 100;
  return Math.min(combined, limit);
}

export interface QuoteList {
  id: string;
  status: string;
  validFrom: string | null;
  validTo: string | null;
  isDefault: boolean;
  maxDiscountPercent: number | null;
  markupPercent?: number | null;
  updatedAt?: string | null;
  items: Array<{ productId: string; price: number }>;
}

export function quoteListPrice(input: {
  productId: string;
  productPrice: number | null;
  productCost?: number | null;
  productMaxDiscountPercent: number | null;
  lists: QuoteList[];
  customerPriceListId: string | null;
  today: string;
}): { listPrice: number; cap: number } {
  const customerList = input.lists.find((list) => list.id === input.customerPriceListId);
  const fallback = input.lists.find((list) => list.isDefault && list.id !== customerList?.id);
  const candidates = [customerList, fallback].filter((list): list is QuoteList => Boolean(list));
  const hasDefault = input.lists.some(
    (list) => list.isDefault && listIsEffective(list, input.today),
  );
  if (!hasDefault) {
    const latest = [...input.lists].sort((left, right) =>
      (right.updatedAt ?? '').localeCompare(left.updatedAt ?? ''),
    );
    for (const list of latest) {
      if (!candidates.some((candidate) => candidate.id === list.id)) candidates.push(list);
    }
  }
  for (const list of candidates) {
    if (!listIsEffective(list, input.today)) continue;
    const listPrice = markedUpListPrice(
      list,
      input.productId,
      input.productPrice,
      input.productCost,
    );
    if (listPrice == null) continue;
    return {
      listPrice,
      cap: discountCap(list.maxDiscountPercent, input.productMaxDiscountPercent),
    };
  }
  return {
    listPrice: input.productPrice ?? 0,
    cap: discountCap(null, input.productMaxDiscountPercent),
  };
}

function listIsEffective(list: QuoteList, today: string): boolean {
  if (list.status !== 'ACTIVE') return false;
  if (list.validFrom && list.validFrom > today) return false;
  if (list.validTo && list.validTo < today) return false;
  return true;
}

function markedUpListPrice(
  list: QuoteList,
  productId: string,
  productPrice: number | null,
  productCost: number | null | undefined,
): number | null {
  if (list.markupPercent != null) {
    const base = productCost ?? productPrice;
    if (base == null) return null;
    return Math.round(base * (1 + list.markupPercent / 100) * 10000) / 10000;
  }
  return list.items.find((row) => row.productId === productId)?.price ?? null;
}

export function estimateUnit(
  listPrice: number,
  itemPercent: number,
  orderPercent: number,
  cap: number,
  minimumPrice: number | null,
): number {
  const applied = appliedDiscountPercent(itemPercent, orderPercent, cap);
  let unit = listPrice * (1 - applied / 100);
  if (minimumPrice != null && unit < minimumPrice && minimumPrice <= listPrice) unit = minimumPrice;
  if (unit > listPrice) unit = listPrice;
  if (unit < 0) unit = 0;
  return unit;
}

function clampCap(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  if (value >= 100) return 100;
  return value;
}
