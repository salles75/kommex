import { HttpStatus } from '@nestjs/common';
import Decimal from 'decimal.js';
import { and, eq, sql } from 'drizzle-orm';

import { DomainError, domainProblem } from '../common/http';
import { databaseDecimal, toDecimal } from '../common/numeric';
import { cashRegisters, cashSessions, salePayments, storeVouchers } from '../database/schema';
import type { AuthenticatedUser } from '../identity/identity.module';
import { can } from '../identity/permissions';
import type { AppTransaction } from '../inventory/inventory.ledger';
import { settleSale, type TenderLine } from './settle';

export function assertOwnCashSession(
  session: { openedBy: string | null },
  principal: AuthenticatedUser,
): void {
  if (session.openedBy !== principal.userId && !can(principal, 'cash.session.any')) {
    throw domainProblem(
      'CASH_SESSION_FORBIDDEN',
      'Cash session belongs to another operator',
      HttpStatus.FORBIDDEN,
    );
  }
}

export async function recordSalePayments(
  tx: AppTransaction,
  principal: AuthenticatedUser,
  order: {
    id: string;
    warehouseId: string;
    channel: string;
    paymentMode: string;
    total: Decimal.Value;
  },
  input: {
    sessionId?: string;
    collectedExternally?: boolean;
    tenders?: Array<TenderLine & { voucherId?: string; authorizationCode?: string }>;
  },
): Promise<{ change: Decimal; financed: Decimal; sessionId: string | null }> {
  const tenders = input.tenders ?? [];
  if (!input.sessionId && !input.collectedExternally) {
    throw domainProblem(
      'CASH_SESSION_REQUIRED',
      'Sales require an open cash session',
      HttpStatus.CONFLICT,
    );
  }

  let sessionId: string | null = null;
  if (input.sessionId) {
    const session = await tx.query.cashSessions.findFirst({
      where: and(
        eq(cashSessions.organizationId, principal.organizationId),
        eq(cashSessions.id, input.sessionId),
      ),
    });
    if (!session || session.status !== 'OPEN') {
      throw domainProblem('CASH_SESSION_CLOSED', 'Cash session is not open', HttpStatus.CONFLICT);
    }
    assertOwnCashSession(session, principal);
    const register = await tx.query.cashRegisters.findFirst({
      where: and(
        eq(cashRegisters.organizationId, principal.organizationId),
        eq(cashRegisters.id, session.registerId),
      ),
    });
    if (!register || register.warehouseId !== order.warehouseId) {
      throw new DomainError('O depósito da venda não é o do caixa aberto.', HttpStatus.CONFLICT);
    }
    sessionId = session.id;
  }

  const channel = order.channel === 'COUNTER' || order.channel === 'FIELD' ? order.channel : 'ORDER';
  const paymentMode = order.paymentMode === 'CASH' ? 'CASH' : 'CREDIT';
  const settlement = settleSale({
    channel,
    paymentMode,
    total: order.total,
    tenders,
  });

  for (const tender of tenders) {
    if (tender.method === 'STORE_CREDIT') {
      if (!tender.voucherId) {
        throw domainProblem('VOUCHER_REQUIRED', 'Store credit requires a voucher', HttpStatus.CONFLICT);
      }
      const [voucher] = await tx
        .select()
        .from(storeVouchers)
        .where(
          and(
            eq(storeVouchers.organizationId, principal.organizationId),
            eq(storeVouchers.id, tender.voucherId),
          ),
        )
        .for('update');
      if (!voucher || voucher.status !== 'OPEN') {
        throw domainProblem('VOUCHER_CLOSED', 'Voucher is not open', HttpStatus.CONFLICT);
      }
      const next = toDecimal(voucher.balance).minus(toDecimal(tender.amount));
      if (next.isNegative()) {
        throw domainProblem('VOUCHER_BALANCE', 'Voucher balance is insufficient', HttpStatus.CONFLICT);
      }
      await tx
        .update(storeVouchers)
        .set({
          balance: next.toFixed(4),
          status: next.isZero() ? 'REDEEMED' : 'OPEN',
          updatedAt: new Date(),
        })
        .where(eq(storeVouchers.id, voucher.id));
    }
    await tx.insert(salePayments).values({
      organizationId: principal.organizationId,
      salesOrderId: order.id,
      cashSessionId: sessionId,
      method: tender.method,
      amount: databaseDecimal(tender.amount, 'amount'),
      voucherId: tender.voucherId,
      authorizationCode:
        (tender.method === 'CARD' || tender.method === 'DEBIT') && tender.authorizationCode?.trim()
          ? tender.authorizationCode.trim().slice(0, 40)
          : null,
      createdBy: principal.userId,
    });
  }

  return { change: settlement.change, financed: settlement.financed, sessionId };
}

export async function sessionCashPosition(
  tx: AppTransaction,
  organizationId: string,
  sessionId: string,
): Promise<{ supplies: Decimal; withdrawals: Decimal; cashTendered: Decimal; changeGiven: Decimal }> {
  const totals = await tx.execute<{
    supplies: string;
    withdrawals: string;
    cash_tendered: string;
    change_given: string;
  }>(sql`
    select
      coalesce((
        select sum(amount) from cash_movements
        where organization_id = ${organizationId} and session_id = ${sessionId} and kind = 'SUPPLY'
      ), 0) as supplies,
      coalesce((
        select sum(amount) from cash_movements
        where organization_id = ${organizationId} and session_id = ${sessionId} and kind = 'WITHDRAWAL'
      ), 0) as withdrawals,
      coalesce((
        select sum(amount) from sale_payments
        where organization_id = ${organizationId} and cash_session_id = ${sessionId} and method = 'CASH'
      ), 0) as cash_tendered,
      coalesce((
        select sum(change_amount) from sales_orders
        where organization_id = ${organizationId}
          and id in (
            select sales_order_id from sale_payments
            where organization_id = ${organizationId} and cash_session_id = ${sessionId}
          )
      ), 0) as change_given
  `);
  const row = totals.rows[0];
  return {
    supplies: toDecimal(row?.supplies ?? 0),
    withdrawals: toDecimal(row?.withdrawals ?? 0),
    cashTendered: toDecimal(row?.cash_tendered ?? 0),
    changeGiven: toDecimal(row?.change_given ?? 0),
  };
}

export async function sessionSalesSummary(
  tx: AppTransaction,
  organizationId: string,
  session: { id: string; openingAmount: string },
): Promise<{
  cashSales: Decimal;
  pixSales: Decimal;
  cardSales: Decimal;
  salesTotal: Decimal;
}> {
  const position = await sessionCashPosition(tx, organizationId, session.id);
  const tenders = await tx.execute<{ pix: string; card: string; credit: string }>(sql`
    select
      coalesce(sum(amount) filter (where method = 'PIX'), 0) as pix,
      coalesce(sum(amount) filter (where method in ('CARD', 'DEBIT')), 0) as card,
      coalesce(sum(amount) filter (where method = 'STORE_CREDIT'), 0) as credit
    from sale_payments
    where organization_id = ${organizationId} and cash_session_id = ${session.id}
  `);
  const row = tenders.rows[0];
  const cashSales = position.cashTendered.minus(position.changeGiven);
  const pixSales = toDecimal(row?.pix ?? 0);
  const cardSales = toDecimal(row?.card ?? 0);
  const creditSales = toDecimal(row?.credit ?? 0);
  return {
    cashSales,
    pixSales,
    cardSales,
    salesTotal: cashSales.plus(pixSales).plus(cardSales).plus(creditSales),
  };
}
