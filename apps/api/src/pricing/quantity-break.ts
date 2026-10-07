import Decimal from 'decimal.js';

import { toDecimal } from '../common/numeric';

export function pickQuantityBreak(
  basePrice: Decimal.Value,
  breaks: Array<{ minQuantity: Decimal.Value; price: Decimal.Value }>,
  quantity: Decimal.Value,
): Decimal {
  const qty = toDecimal(quantity);
  let selected = toDecimal(basePrice);
  let bestMin = new Decimal(0);
  let matched = false;
  for (const item of breaks) {
    const min = toDecimal(item.minQuantity);
    if (qty.greaterThanOrEqualTo(min) && (!matched || min.greaterThan(bestMin))) {
      matched = true;
      bestMin = min;
      selected = toDecimal(item.price);
    }
  }
  return selected;
}
