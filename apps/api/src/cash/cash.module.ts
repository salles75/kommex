import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Module,
  Param,
  Post,
} from '@nestjs/common';
import {
  CashMovementRequest,
  CloseCashSessionRequest,
  CreateCashRegisterRequest,
  OpenCashSessionRequest,
  cashMovementRequestSchema,
  closeCashSessionRequestSchema,
  createCashRegisterRequestSchema,
  openCashSessionRequestSchema,
  uuidSchema,
} from '@kommex/contracts';
import { and, desc, eq } from 'drizzle-orm';

import { AuditModule, AuditService } from '../audit/audit.module';
import { DomainError, ZodValidationPipe, domainProblem } from '../common/http';
import { databaseDecimal, toDecimal } from '../common/numeric';
import { DatabaseService } from '../database/database.service';
import { assertStoreReady, StoreGate } from '../database/store-gate';
import { auditEvents, cashMovements, cashRegisters, cashSessions, users } from '../database/schema';
import { assertPermission, type AuthenticatedUser } from '../identity/identity.module';
import { CurrentTenant } from '../tenants/tenants.module';
import { expectedDrawerCash } from './settle';
import { assertOwnCashSession, sessionCashPosition, sessionSalesSummary } from './record-payments';

@Controller('cash')
export class CashController {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
    private readonly gate: StoreGate,
  ) {}

  @Get('registers')
  registers(@CurrentTenant() principal: AuthenticatedUser) {
    return this.database.db
      .select()
      .from(cashRegisters)
      .where(eq(cashRegisters.organizationId, principal.organizationId))
      .orderBy(cashRegisters.name);
  }

  @Post('registers')
  async createRegister(
    @CurrentTenant() principal: AuthenticatedUser,
    @Body(new ZodValidationPipe(createCashRegisterRequestSchema)) input: CreateCashRegisterRequest,
  ) {
    assertPermission(principal, 'cash.session');
    const [created] = await this.database.db
      .insert(cashRegisters)
      .values({
        organizationId: principal.organizationId,
        branchId: input.branchId,
        warehouseId: input.warehouseId,
        name: input.name,
      })
      .returning();
    return created;
  }

  @Get('sessions')
  sessions(@CurrentTenant() principal: AuthenticatedUser) {
    return this.database.db
      .select()
      .from(cashSessions)
      .where(eq(cashSessions.organizationId, principal.organizationId))
      .orderBy(desc(cashSessions.openedAt));
  }

  @Get('sessions/:id/summary')
  async summary(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) sessionId: string,
  ) {
    const session = await this.database.db.query.cashSessions.findFirst({
      where: and(
        eq(cashSessions.organizationId, principal.organizationId),
        eq(cashSessions.id, sessionId),
      ),
    });
    if (!session) throw new DomainError('Cash session not found', HttpStatus.NOT_FOUND);
    const [operator] = session.openedBy
      ? await this.database.db
          .select({ name: users.name })
          .from(users)
          .where(eq(users.id, session.openedBy))
          .limit(1)
      : [];
    const numbers = await this.database.db.transaction((tx) =>
      sessionSalesSummary(tx, principal.organizationId, session),
    );
    return {
      operatorName: operator?.name ?? null,
      openingAmount: session.openingAmount,
      cashSales: numbers.cashSales.toFixed(4),
      pixSales: numbers.pixSales.toFixed(4),
      cardSales: numbers.cardSales.toFixed(4),
      salesTotal: numbers.salesTotal.toFixed(4),
    };
  }

  @Post('sessions')
  async open(
    @CurrentTenant() principal: AuthenticatedUser,
    @Body(new ZodValidationPipe(openCashSessionRequestSchema)) input: OpenCashSessionRequest,
  ) {
    assertPermission(principal, 'cash.session');
    assertStoreReady(this.gate);
    return this.database.db.transaction(async (tx) => {
      const existing = await tx.query.cashSessions.findFirst({
        where: and(
          eq(cashSessions.organizationId, principal.organizationId),
          eq(cashSessions.idempotencyKey, input.idempotencyKey),
        ),
      });
      if (existing) return { ...existing, idempotent: true };
      const [created] = await tx
        .insert(cashSessions)
        .values({
          organizationId: principal.organizationId,
          registerId: input.registerId,
          openedBy: principal.userId,
          openingAmount: databaseDecimal(input.openingAmount, 'openingAmount'),
          idempotencyKey: input.idempotencyKey,
        })
        .returning();
      await tx.insert(auditEvents).values(
        this.audit.event({
          organizationId: principal.organizationId,
          actorUserId: principal.userId,
          action: 'cash_session.opened',
          entityType: 'cash_session',
          entityId: created!.id,
        }),
      );
      return { ...created!, idempotent: false };
    });
  }

  @Post('sessions/:id/movements')
  @HttpCode(HttpStatus.OK)
  async move(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) sessionId: string,
    @Body(new ZodValidationPipe(cashMovementRequestSchema)) input: CashMovementRequest,
  ) {
    assertPermission(principal, 'cash.movement');
    return this.database.db.transaction(async (tx) => {
      const session = await tx.query.cashSessions.findFirst({
        where: and(
          eq(cashSessions.organizationId, principal.organizationId),
          eq(cashSessions.id, sessionId),
        ),
      });
      if (!session || session.status !== 'OPEN') {
        throw domainProblem('CASH_SESSION_CLOSED', 'Cash session is not open', HttpStatus.CONFLICT);
      }
      assertOwnCashSession(session, principal);
      if (input.kind === 'WITHDRAWAL') {
        const position = await sessionCashPosition(tx, principal.organizationId, session.id);
        const expected = expectedDrawerCash({
          opening: session.openingAmount,
          supplies: position.supplies,
          withdrawals: position.withdrawals,
          cashTendered: position.cashTendered,
          changeGiven: position.changeGiven,
        });
        if (toDecimal(input.amount).greaterThan(expected)) {
          throw domainProblem(
            'CASH_WITHDRAWAL_EXCEEDS',
            'Withdrawal exceeds the cash in the drawer',
            HttpStatus.CONFLICT,
          );
        }
      }
      const [created] = await tx
        .insert(cashMovements)
        .values({
          organizationId: principal.organizationId,
          sessionId: session.id,
          kind: input.kind,
          amount: databaseDecimal(input.amount, 'amount'),
          reason: input.reason,
          createdBy: principal.userId,
        })
        .returning();
      await tx.insert(auditEvents).values(
        this.audit.event({
          organizationId: principal.organizationId,
          actorUserId: principal.userId,
          action: 'cash_movement.created',
          entityType: 'cash_session',
          entityId: session.id,
          payload: { kind: input.kind, amount: input.amount },
        }),
      );
      return created;
    });
  }

  @Post('sessions/:id/close')
  @HttpCode(HttpStatus.OK)
  async close(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) sessionId: string,
    @Body(new ZodValidationPipe(closeCashSessionRequestSchema)) input: CloseCashSessionRequest,
  ) {
    assertPermission(principal, 'cash.session');
    return this.database.db.transaction(async (tx) => {
      const session = await tx.query.cashSessions.findFirst({
        where: and(
          eq(cashSessions.organizationId, principal.organizationId),
          eq(cashSessions.id, sessionId),
        ),
      });
      if (!session) throw new DomainError('Cash session not found', HttpStatus.NOT_FOUND);
      if (session.status === 'CLOSED') return { ...session, idempotent: true };
      assertOwnCashSession(session, principal);
      const position = await sessionCashPosition(tx, principal.organizationId, session.id);
      const expected = expectedDrawerCash({
        opening: session.openingAmount,
        supplies: position.supplies,
        withdrawals: position.withdrawals,
        cashTendered: position.cashTendered,
        changeGiven: position.changeGiven,
      });
      const counted = toDecimal(input.countedCash);
      const [closed] = await tx
        .update(cashSessions)
        .set({
          status: 'CLOSED',
          expectedCash: expected.toFixed(4),
          countedCash: counted.toFixed(4),
          differenceCash: counted.minus(expected).toFixed(4),
          closedAt: new Date(),
          closedBy: principal.userId,
        })
        .where(eq(cashSessions.id, session.id))
        .returning();
      await tx.insert(auditEvents).values(
        this.audit.event({
          organizationId: principal.organizationId,
          actorUserId: principal.userId,
          action: 'cash_session.closed',
          entityType: 'cash_session',
          entityId: session.id,
          payload: {
            expectedCash: expected.toFixed(4),
            countedCash: counted.toFixed(4),
          },
        }),
      );
      return { ...closed!, idempotent: false };
    });
  }
}

@Module({
  imports: [AuditModule],
  controllers: [CashController],
})
export class CashModule {}
