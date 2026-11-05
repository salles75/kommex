import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Module,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import {
  CreatePurchaseOrderRequest,
  UpdatePurchaseOrderRequest,
  createPurchaseOrderRequestSchema,
  receivePurchaseRequestSchema,
  updatePurchaseOrderRequestSchema,
  uuidSchema,
} from '@kommex/contracts';
import { AuditModule, AuditService } from '../audit/audit.module';
import { ZodValidationPipe } from '../common/http';
import { DatabaseService } from '../database/database.service';
import { AuthenticatedUser } from '../identity/identity.module';
import { CurrentTenant } from '../tenants/tenants.module';
import { issuePurchaseEntryNote } from './entry-note';
import { NfeController, NfeService } from './purchases.nfe';
import { PurchasesService } from './purchases.service';

@Controller('purchases/orders')
export class PurchasesController {
  constructor(
    private readonly purchases: PurchasesService,
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  list(@CurrentTenant() principal: AuthenticatedUser) {
    return this.purchases.list(principal.organizationId);
  }

  @Get(':id')
  detail(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) orderId: string,
  ) {
    return this.purchases.detail(principal.organizationId, orderId);
  }

  @Post()
  create(
    @CurrentTenant() principal: AuthenticatedUser,
    @Body(new ZodValidationPipe(createPurchaseOrderRequestSchema))
    input: CreatePurchaseOrderRequest,
  ) {
    return this.purchases.create(principal, input);
  }

  @Patch(':id')
  update(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) orderId: string,
    @Body(new ZodValidationPipe(updatePurchaseOrderRequestSchema))
    input: UpdatePurchaseOrderRequest,
  ) {
    return this.purchases.update(principal, orderId, input);
  }

  @Post(':id/approve')
  @HttpCode(HttpStatus.OK)
  approve(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) orderId: string,
  ) {
    return this.purchases.approve(principal, orderId);
  }

  @Post(':id/entry-note')
  @HttpCode(HttpStatus.OK)
  entryNote(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) orderId: string,
    @Body() body: { idempotencyKey?: string },
  ) {
    const idempotencyKey =
      typeof body?.idempotencyKey === 'string' && body.idempotencyKey.trim()
        ? body.idempotencyKey.trim()
        : `purchase-entry:${orderId}`;
    return issuePurchaseEntryNote(this.database, this.audit, principal, orderId, idempotencyKey);
  }

  @Post(':id/receive')
  @HttpCode(HttpStatus.OK)
  receive(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) orderId: string,
    @Body() body: unknown,
  ) {
    const parsed = receivePurchaseRequestSchema.parse(
      body && typeof body === 'object' ? body : {},
    );
    return this.purchases.receive(principal, orderId, parsed.placements);
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) orderId: string,
  ) {
    return this.purchases.cancel(principal, orderId);
  }
}

@Module({
  imports: [AuditModule],
  controllers: [PurchasesController, NfeController],
  providers: [PurchasesService, NfeService],
})
export class PurchasesModule {}
