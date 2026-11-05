import Decimal from 'decimal.js';

import { money, percentageOf, toDecimal } from '../common/numeric';

export function commissionAmount(
  sales: Decimal.Value,
  commissionPercent: Decimal.Value,
): Decimal {
  return percentageOf(sales, commissionPercent);
}

export function averageTicket(total: Decimal.Value, count: number): Decimal | null {
  if (!Number.isInteger(count) || count <= 0) return null;
  return money(toDecimal(total).div(count));
}

export function periodChangePercent(current: Decimal.Value, previous: Decimal.Value): Decimal | null {
  const base = toDecimal(previous);
  if (base.isZero()) return null;
  return toDecimal(current).minus(base).div(base).times(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}
