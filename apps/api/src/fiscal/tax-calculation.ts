import type Decimal from 'decimal.js';

import { money, percentageOf, quantityDecimal, unitDecimal } from '../common/numeric';

type OptionalRate = Decimal.Value | null | undefined;

export interface TaxSnapshotInput {
  quantity: Decimal.Value;
  unitPrice: Decimal.Value;
  icmsRate?: OptionalRate;
  pisRate?: OptionalRate;
  cofinsRate?: OptionalRate;
}

export interface TaxSnapshot {
  lineTotal: Decimal;
  taxBase: Decimal;
  icmsRate: Decimal | null;
  icmsAmount: Decimal | null;
  pisRate: Decimal | null;
  pisAmount: Decimal | null;
  cofinsRate: Decimal | null;
  cofinsAmount: Decimal | null;
}

export function calculateTaxSnapshot(input: TaxSnapshotInput): TaxSnapshot {
  const lineTotal = money(quantityDecimal(input.quantity).mul(unitDecimal(input.unitPrice)));
  const taxBase = lineTotal;
  const tax = (rate: OptionalRate) =>
    rate == null
      ? { rate: null, amount: null }
      : { rate: unitDecimal(rate), amount: percentageOf(taxBase, rate) };
  const icms = tax(input.icmsRate);
  const pis = tax(input.pisRate);
  const cofins = tax(input.cofinsRate);
  return {
    lineTotal,
    taxBase,
    icmsRate: icms.rate,
    icmsAmount: icms.amount,
    pisRate: pis.rate,
    pisAmount: pis.amount,
    cofinsRate: cofins.rate,
    cofinsAmount: cofins.amount,
  };
}

export function calculateDifal(input: {
  taxBase: Decimal.Value;
  originRate: OptionalRate;
  destinationRate: OptionalRate;
}): Decimal | null {
  if (input.originRate == null || input.destinationRate == null) return null;
  const spread = unitDecimal(input.destinationRate).minus(unitDecimal(input.originRate));
  if (spread.lessThanOrEqualTo(0)) return money(0);
  return percentageOf(input.taxBase, spread);
}
