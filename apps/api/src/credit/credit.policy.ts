import Decimal from 'decimal.js';

export function confirmedCreditAvailable(
  limit: Decimal.Value | null | undefined,
  confirmedExposure: Decimal.Value,
): Decimal | null {
  if (limit == null) return null;
  return new Decimal(limit.toString()).minus(new Decimal(confirmedExposure.toString()));
}

export function creditAllowsOrder(
  available: Decimal | null,
  orderTotal: Decimal.Value,
): boolean {
  if (available === null) return true;
  return available.greaterThanOrEqualTo(new Decimal(orderTotal.toString()));
}
