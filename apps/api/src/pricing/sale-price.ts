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

export function effectiveMaxDiscountPercent(
  listMax: Decimal.Value | null | undefined,
  productMax: Decimal.Value | null | undefined,
): Decimal {
  if (listMax != null) return toDecimal(listMax);
  if (productMax != null) return toDecimal(productMax);
  return new Decimal(0);
}
