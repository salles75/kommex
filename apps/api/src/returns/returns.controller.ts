import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
} from '@nestjs/common';
import {
  CreatePurchaseReturnRequest,
  createPurchaseReturnRequestSchema,
  CreateSalesReturnRequest,
  createSalesReturnRequestSchema,
  uuidSchema,
} from '@kommex/contracts';

import { ZodValidationPipe } from '../common/http';
import { AuthenticatedUser } from '../identity/identity.module';
import { CurrentTenant } from '../tenants/tenants.module';
import { ReturnsService } from './returns.service';

@Controller('sales/returns')
export class SalesReturnsController {
  constructor(private readonly returns: ReturnsService) {}

  @Get()
  list(@CurrentTenant() principal: AuthenticatedUser) {
    return this.returns.listSales(principal.organizationId);
  }

  @Get(':id')
  detail(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
  ) {
    return this.returns.detailSales(principal.organizationId, id);
  }

  @Post()
  create(
    @CurrentTenant() principal: AuthenticatedUser,
    @Body(new ZodValidationPipe(createSalesReturnRequestSchema)) input: CreateSalesReturnRequest,
  ) {
    return this.returns.createSales(principal, input);
  }

  @Post(':id/confirm')
  @HttpCode(HttpStatus.OK)
  confirm(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
  ) {
    return this.returns.confirmSales(principal, id);
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
  ) {
    return this.returns.cancelSales(principal, id);
  }
}

@Controller('purchases/returns')
export class PurchaseReturnsController {
  constructor(private readonly returns: ReturnsService) {}

  @Get()
  list(@CurrentTenant() principal: AuthenticatedUser) {
    return this.returns.listPurchases(principal.organizationId);
  }

  @Get(':id')
  detail(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
  ) {
    return this.returns.detailPurchase(principal.organizationId, id);
  }

  @Post()
  create(
    @CurrentTenant() principal: AuthenticatedUser,
    @Body(new ZodValidationPipe(createPurchaseReturnRequestSchema))
    input: CreatePurchaseReturnRequest,
  ) {
    return this.returns.createPurchase(principal, input);
  }

  @Post(':id/confirm')
  @HttpCode(HttpStatus.OK)
  confirm(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
  ) {
    return this.returns.confirmPurchase(principal, id);
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
  ) {
    return this.returns.cancelPurchase(principal, id);
  }
}
