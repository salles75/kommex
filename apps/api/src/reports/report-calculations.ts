import type Decimal from 'decimal.js';

import { percentageOf } from '../common/numeric';

export function commissionAmount(
  sales: Decimal.Value,
  commissionPercent: Decimal.Value,
): Decimal {
  return percentageOf(sales, commissionPercent);
}
