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

export type AbcClass = 'A' | 'B' | 'C';

export interface AbcClassified {
  share: number;
  cumulative: number;
  className: AbcClass;
}

export function classifyAbc(amounts: Decimal.Value[]): AbcClassified[] {
  const values = amounts.map((amount) => toDecimal(amount));
  const total = values.reduce((sum, value) => sum.plus(value), new Decimal(0));
  if (total.isZero()) {
    return values.map(() => ({ share: 0, cumulative: 0, className: 'C' }));
  }
  let running = new Decimal(0);
  let previous = new Decimal(0);
  return values.map((value, index) => {
    running = running.plus(value);
    const last = index === values.length - 1;
    const cumulative = last ? new Decimal(100) : running.div(total).times(100);
    const className: AbcClass = previous.lt(80) ? 'A' : previous.lt(95) ? 'B' : 'C';
    const share = value.div(total).times(100);
    previous = running.div(total).times(100);
    return {
      share: share.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber(),
      cumulative: cumulative.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber(),
      className,
    };
  });
}

export function periodChangePercent(current: Decimal.Value, previous: Decimal.Value): Decimal | null {
  const base = toDecimal(previous);
  if (base.isZero()) return null;
  return toDecimal(current).minus(base).div(base).times(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}
