import { HttpStatus } from '@nestjs/common';
import Decimal from 'decimal.js';

import { domainProblem } from '../common/http';
import { money, toDecimal } from '../common/numeric';

export const PAYMENT_SHORT = 'PAYMENT_SHORT';
export const PAYMENT_EXCEEDS = 'PAYMENT_EXCEEDS';

export interface TenderLine {
  method: 'CASH' | 'PIX' | 'CARD' | 'STORE_CREDIT';
  amount: Decimal.Value;
}

export interface Settlement {
  change: Decimal;
  financed: Decimal;
  tendered: Decimal;
}

export function settleSale(input: {
  channel: 'COUNTER' | 'ORDER' | 'FIELD';
  paymentMode: 'CASH' | 'CREDIT';
  total: Decimal.Value;
  tenders: TenderLine[];
}): Settlement {
  const total = money(input.total);
  const tendered = money(
    input.tenders.reduce((sum, tender) => sum.plus(toDecimal(tender.amount)), new Decimal(0)),
  );
  const cash = money(
    input.tenders
      .filter((tender) => tender.method === 'CASH')
      .reduce((sum, tender) => sum.plus(toDecimal(tender.amount)), new Decimal(0)),
  );
  const nonCash = money(tendered.minus(cash));

  if (nonCash.greaterThan(total)) {
    throw domainProblem(PAYMENT_EXCEEDS, 'Change can only come from cash', HttpStatus.CONFLICT);
  }

  const change = tendered.greaterThan(total) ? money(tendered.minus(total)) : new Decimal(0);
  const applied = money(tendered.minus(change));
  const financed = money(total.minus(applied));

  if (input.channel === 'COUNTER' && input.paymentMode === 'CASH' && financed.greaterThan(0)) {
    throw domainProblem(PAYMENT_SHORT, 'Counter sale must be paid in full', HttpStatus.CONFLICT);
  }
  if (input.paymentMode === 'CASH') {
    return { change, financed: new Decimal(0), tendered };
  }
  return { change, financed, tendered };
}

export function expectedDrawerCash(input: {
  opening: Decimal.Value;
  supplies: Decimal.Value;
  withdrawals: Decimal.Value;
  cashTendered: Decimal.Value;
  changeGiven: Decimal.Value;
}): Decimal {
  return money(
    toDecimal(input.opening)
      .plus(toDecimal(input.supplies))
      .minus(toDecimal(input.withdrawals))
      .plus(toDecimal(input.cashTendered))
      .minus(toDecimal(input.changeGiven)),
  );
}
