import { HttpStatus } from '@nestjs/common';
import Decimal from 'decimal.js';

import { domainProblem } from '../common/http';
import { money, toDecimal } from '../common/numeric';

export const SETTLEMENT_EXCEEDS = 'SETTLEMENT_EXCEEDS';

export function addIsoDays(from: Date, days: number): string {
  const date = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function splitInstallments(total: Decimal.Value, count: number): Decimal[] {
  if (!Number.isInteger(count) || count < 1) {
    throw domainProblem(
      'INVALID_INSTALLMENTS',
      'Installment count must be at least 1',
      HttpStatus.BAD_REQUEST,
    );
  }
  const amount = money(total);
  const base = amount.div(count).toDecimalPlaces(2, Decimal.ROUND_DOWN);
  const parts: Decimal[] = [];
  let allocated = new Decimal(0);
  for (let index = 0; index < count - 1; index += 1) {
    parts.push(base);
    allocated = allocated.plus(base);
  }
  parts.push(money(amount.minus(allocated)));
  return parts;
}

export function applySettlement(
  balance: Decimal.Value,
  amount: Decimal.Value,
): { balance: Decimal; status: 'PARTIAL' | 'PAID' } {
  const open = money(balance);
  const payment = money(amount);
  if (payment.greaterThan(open)) {
    throw domainProblem(
      SETTLEMENT_EXCEEDS,
      'Settlement exceeds the open balance',
      HttpStatus.CONFLICT,
    );
  }
  const next = money(open.minus(payment));
  return { balance: next, status: next.isZero() ? 'PAID' : 'PARTIAL' };
}
