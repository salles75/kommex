import Decimal from 'decimal.js';

import { toDecimal } from '../common/numeric';

export function priceFromMarkup(cost: Decimal.Value, markupPercent: Decimal.Value): string {
  return toDecimal(cost)
    .mul(new Decimal(1).plus(toDecimal(markupPercent).div(100)))
    .toDecimalPlaces(4, Decimal.ROUND_HALF_UP)
    .toFixed(4);
}
