import { HttpStatus } from '@nestjs/common';
import Decimal from 'decimal.js';
import { DomainError, domainProblem } from '../common/http';
import { toDecimal } from '../common/numeric';

export const DISCOUNT_UNAUTHORIZED = 'DISCOUNT_UNAUTHORIZED';

export interface SalePriceDecision {
  unitPrice: Decimal;
  listUnitPrice: Decimal;
  discountPercent: Decimal;
  authorizedOverride: boolean;
}

export function decideSaleUnitPrice(input: {
  canOverrideDiscount: boolean;
  resolvedUnitPrice: Decimal.Value;
  requestedUnitPrice?: Decimal.Value | null;
  minimumPrice: Decimal.Value | null;
  maxDiscountPercent: Decimal.Value;
  productId: string;
}): SalePriceDecision {
  const listUnitPrice = toDecimal(input.resolvedUnitPrice);
  const unitPrice =
    input.requestedUnitPrice == null ? listUnitPrice : toDecimal(input.requestedUnitPrice);

  if (input.minimumPrice != null && unitPrice.lessThan(toDecimal(input.minimumPrice))) {
    throw new DomainError(
      `Resolved price is below the minimum price for product ${input.productId}`,
      HttpStatus.CONFLICT,
    );
  }

  if (
    input.requestedUnitPrice == null ||
    unitPrice.greaterThanOrEqualTo(listUnitPrice) ||
    listUnitPrice.isZero()
  ) {
    return {
      unitPrice,
      listUnitPrice,
      discountPercent: new Decimal(0),
      authorizedOverride: false,
    };
  }

  const discountPercent = listUnitPrice.minus(unitPrice).div(listUnitPrice).mul(100);
  const maxDiscountPercent = toDecimal(input.maxDiscountPercent);
  if (discountPercent.lessThanOrEqualTo(maxDiscountPercent)) {
    return {
      unitPrice,
      listUnitPrice,
      discountPercent,
      authorizedOverride: false,
    };
  }
  if (!input.canOverrideDiscount) {
    throw domainProblem(
      DISCOUNT_UNAUTHORIZED,
      'Discount exceeds the authorized limit',
      HttpStatus.FORBIDDEN,
    );
  }
  return {
    unitPrice,
    listUnitPrice,
    discountPercent,
    authorizedOverride: true,
  };
}

export function quoteSaleUnitPrice(input: {
  catalogUnitPrice: Decimal.Value;
  requestedUnitPrice?: Decimal.Value | null;
  itemPercent?: Decimal.Value | null;
  orderPercent?: Decimal.Value | null;
  maxDiscountPercent: Decimal.Value;
  minimumPrice?: Decimal.Value | null;
  canOverrideDiscount: boolean;
}): { unitPrice: Decimal; discountPercent: Decimal; limited: boolean } {
  const catalog = toDecimal(input.catalogUnitPrice);
  const hasDiscount = input.itemPercent != null || input.orderPercent != null;
  const base = input.requestedUnitPrice == null ? catalog : toDecimal(input.requestedUnitPrice);
  const priced = hasDiscount
    ? stackedDiscountUnitPrice({
        listUnitPrice: base,
        itemPercent: input.itemPercent,
        orderPercent: input.orderPercent,
        maxDiscountPercent: input.canOverrideDiscount ? 100 : input.maxDiscountPercent,
        minimumPrice: input.minimumPrice,
      })
    : {
        unitPrice: base,
        discountPercent: catalog.isZero()
          ? new Decimal(0)
          : Decimal.max(catalog.minus(base), 0).div(catalog).mul(100),
        limited: false,
      };

  if (input.canOverrideDiscount || !priced.unitPrice.lessThan(catalog)) {
    return priced;
  }

  const floor = stackedDiscountUnitPrice({
    listUnitPrice: catalog,
    itemPercent: 100,
    maxDiscountPercent: input.maxDiscountPercent,
    minimumPrice: input.minimumPrice,
  }).unitPrice;
  if (!priced.unitPrice.lessThan(floor)) return priced;

  const unitPrice = floor;
  const discountPercent = catalog.isZero() ? new Decimal(0) : catalog.minus(unitPrice).div(catalog).mul(100);
  return { unitPrice, discountPercent, limited: true };
}

export function stackedDiscountUnitPrice(input: {
  listUnitPrice: Decimal.Value;
  itemPercent?: Decimal.Value | null;
  orderPercent?: Decimal.Value | null;
  maxDiscountPercent: Decimal.Value;
  minimumPrice?: Decimal.Value | null;
}): { unitPrice: Decimal; discountPercent: Decimal; limited: boolean } {
  const list = toDecimal(input.listUnitPrice);
  const cap = Decimal.min(Decimal.max(toDecimal(input.maxDiscountPercent), 0), 100);
  const item = Decimal.min(Decimal.max(toDecimal(input.itemPercent ?? 0), 0), 100);
  const order = Decimal.min(Decimal.max(toDecimal(input.orderPercent ?? 0), 0), 100);
  const combined = new Decimal(1)
    .minus(new Decimal(1).minus(item.div(100)).mul(new Decimal(1).minus(order.div(100))))
    .mul(100);
  const applied = Decimal.min(combined, cap);
  let unit = list.mul(new Decimal(1).minus(applied.div(100))).toDecimalPlaces(4, Decimal.ROUND_HALF_UP);
  if (unit.greaterThan(list)) unit = list;
  if (unit.isNegative()) unit = new Decimal(0);
  const minimum = input.minimumPrice == null ? null : toDecimal(input.minimumPrice);
  if (minimum != null && unit.lessThan(minimum) && minimum.lessThanOrEqualTo(list)) {
    unit = minimum.toDecimalPlaces(4, Decimal.ROUND_HALF_UP);
  }
  const discountPercent = list.isZero() ? new Decimal(0) : list.minus(unit).div(list).mul(100);
  return {
    unitPrice: unit,
    discountPercent,
    limited: combined.greaterThan(cap) || (minimum != null && applied.greaterThan(discountPercent)),
  };
}

export function effectiveMaxDiscountPercent(
  listMax: Decimal.Value | null | undefined,
  productMax: Decimal.Value | null | undefined,
): Decimal {
  if (listMax != null) return toDecimal(listMax);
  if (productMax != null) return toDecimal(productMax);
  return new Decimal(0);
}
