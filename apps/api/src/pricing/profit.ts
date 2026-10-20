import Decimal from 'decimal.js';

import { money, toDecimal } from '../common/numeric';
import { priceFromMarkup } from './markup';

export function quoteProfit(
  unitPrice: Decimal.Value,
  cost: Decimal.Value | null,
  quantity: Decimal.Value = 1,
): { unitProfit: string | null; lineProfit: string | null; belowCost: boolean } {
  if (cost == null) return { unitProfit: null, lineProfit: null, belowCost: false };
  const unit = money(toDecimal(unitPrice).minus(money(cost)));
  const line = money(unit.mul(toDecimal(quantity)));
  return {
    unitProfit: unit.toFixed(2),
    lineProfit: line.toFixed(2),
    belowCost: unit.isNegative(),
  };
}

export function applyChannelProfit(
  receives: string | null,
  cost: string | null,
): { cost: string | null; profit: string | null; belowCost: boolean } {
  if (cost == null) return { cost: null, profit: null, belowCost: false };
  const costMoney = money(cost);
  if (receives == null) return { cost: costMoney.toFixed(2), profit: null, belowCost: false };
  const profit = quoteProfit(receives, costMoney);
  return { cost: costMoney.toFixed(2), profit: profit.unitProfit, belowCost: profit.belowCost };
}

export function previewSalePrice(input: {
  cost: Decimal.Value | null;
  markupPercent: Decimal.Value | null;
  price: Decimal.Value | null;
  minimumPrice: Decimal.Value | null;
}): {
  salePrice: string | null;
  fromMarkup: boolean;
  cost: string | null;
  profit: string | null;
  belowCost: boolean;
  belowMinimum: boolean;
} {
  const fromMarkup = input.cost != null && input.markupPercent != null;
  const raw = fromMarkup
    ? priceFromMarkup(input.cost!, input.markupPercent!)
    : input.price == null
      ? null
      : toDecimal(input.price).toFixed(4);
  const cost = input.cost == null ? null : money(input.cost).toFixed(2);
  if (raw == null) {
    return { salePrice: null, fromMarkup, cost, profit: null, belowCost: false, belowMinimum: false };
  }
  const sale = money(raw);
  const profit = quoteProfit(sale, input.cost);
  const belowMinimum =
    input.minimumPrice != null && sale.lessThan(money(input.minimumPrice));
  return {
    salePrice: sale.toFixed(2),
    fromMarkup,
    cost,
    profit: profit.unitProfit,
    belowCost: profit.belowCost,
    belowMinimum,
  };
}
