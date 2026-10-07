import { Body, Controller, Get, HttpCode, HttpStatus, Module, Param, Post } from '@nestjs/common';
import { SettleTitleRequest, settleTitleRequestSchema, uuidSchema } from '@kommex/contracts';
import { and, eq } from 'drizzle-orm';

import { AuditModule, AuditService } from '../audit/audit.module';
import { DomainError, ZodValidationPipe } from '../common/http';
import { databaseDecimal } from '../common/numeric';
import { DatabaseService } from '../database/database.service';
import { auditEvents, payables, receivables } from '../database/schema';
import { assertPermission, type AuthenticatedUser } from '../identity/identity.module';
import { CurrentTenant } from '../tenants/tenants.module';
import { applySettlement } from './titles';

@Controller('finance')
export class FinanceController {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  @Get('receivables')
  receivables(@CurrentTenant() principal: AuthenticatedUser) {
    return this.database.db
      .select()
      .from(receivables)
      .where(eq(receivables.organizationId, principal.organizationId));
  }

  @Get('payables')
  payables(@CurrentTenant() principal: AuthenticatedUser) {
    return this.database.db
      .select()
      .from(payables)
      .where(eq(payables.organizationId, principal.organizationId));
  }

  @Post('receivables/:id/settle')
  @HttpCode(HttpStatus.OK)
  settleReceivable(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Body(new ZodValidationPipe(settleTitleRequestSchema)) input: SettleTitleRequest,
  ) {
    assertPermission(principal, 'finance.settle');
    return this.settle(principal, 'receivable', id, input.amount);
  }

  @Post('payables/:id/settle')
  @HttpCode(HttpStatus.OK)
  settlePayable(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Body(new ZodValidationPipe(settleTitleRequestSchema)) input: SettleTitleRequest,
  ) {
    assertPermission(principal, 'finance.settle');
    return this.settle(principal, 'payable', id, input.amount);
  }

  private settle(
    principal: AuthenticatedUser,
    kind: 'receivable' | 'payable',
    id: string,
    amount: number,
  ) {
    const table = kind === 'receivable' ? receivables : payables;
    return this.database.db.transaction(async (tx) => {
      const [title] = await tx
        .select()
        .from(table)
        .where(and(eq(table.organizationId, principal.organizationId), eq(table.id, id)))
        .for('update');
      if (!title) throw new DomainError('Title not found', HttpStatus.NOT_FOUND);
      if (title.status === 'CANCELED' || title.status === 'PAID') {
        throw new DomainError('Title is not open', HttpStatus.CONFLICT);
      }
      const next = applySettlement(title.balance, amount);
      const [updated] = await tx
        .update(table)
        .set({
          balance: databaseDecimal(next.balance, 'balance'),
          status: next.status,
          updatedAt: new Date(),
        })
        .where(eq(table.id, title.id))
        .returning();
      await tx.insert(auditEvents).values(
        this.audit.event({
          organizationId: principal.organizationId,
          actorUserId: principal.userId,
          action: `${kind}.settled`,
          entityType: kind,
          entityId: title.id,
          payload: { amount },
        }),
      );
      return updated;
    });
  }
}

@Module({
  imports: [AuditModule],
  controllers: [FinanceController],
})
export class FinanceModule {}
