import Decimal from 'decimal.js';
import { HttpStatus } from '@nestjs/common';
import { DomainError } from './http';

const MAX_NUMERIC = new Decimal('999999999999999.9999');
export const MONEY_DECIMAL_PLACES = 2;
export const UNIT_DECIMAL_PLACES = 4;
export const QUANTITY_DECIMAL_PLACES = 4;

export function databaseDecimal(value: Decimal.Value, field: string): string {
  const decimal = value instanceof Decimal ? value : new Decimal(value.toString());
  if (decimal.decimalPlaces() > 4) {
    throw new DomainError(`${field} supports at most 4 decimal places`);
  }
  if (decimal.abs().greaterThan(MAX_NUMERIC)) {
    throw new DomainError(`${field} exceeds the supported numeric limit`);
  }
  return decimal.toFixed(4);
}

export function toDecimal(value: Decimal.Value): Decimal {
  return value instanceof Decimal ? value : new Decimal(value.toString());
}

export function money(value: Decimal.Value): Decimal {
  return toDecimal(value).toDecimalPlaces(MONEY_DECIMAL_PLACES, Decimal.ROUND_HALF_UP);
}

export function unitDecimal(value: Decimal.Value): Decimal {
  return toDecimal(value).toDecimalPlaces(UNIT_DECIMAL_PLACES, Decimal.ROUND_HALF_UP);
}

export function quantityDecimal(value: Decimal.Value): Decimal {
  return toDecimal(value).toDecimalPlaces(QUANTITY_DECIMAL_PLACES, Decimal.ROUND_HALF_UP);
}

export function percentageOf(base: Decimal.Value, percent: Decimal.Value): Decimal {
  return money(toDecimal(base).mul(toDecimal(percent)).div(100));
}
