import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import {
  ConfirmSalesOrderRequest,
  CreateSalesOrderRequest,
  UpdateSalesOrderRequest,
  confirmSalesOrderRequestSchema,
  createSalesOrderRequestSchema,
  updateSalesOrderRequestSchema,
} from '@kommex/contracts';
import { ZodValidationPipe } from '../common/http';
import { AuthenticatedUser } from '../identity/identity.module';
import { CurrentTenant } from '../tenants/tenants.module';
import { SalesService } from './sales.service';

@Controller('sales/orders')
export class SalesController {
  constructor(private readonly sales: SalesService) {}

  @Get()
  list(@CurrentTenant() principal: AuthenticatedUser) {
    return this.sales.list(principal.organizationId);
  }

  @Get(':id')
  detail(@CurrentTenant() principal: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.sales.detail(principal.organizationId, id);
  }

  @Post()
  create(
    @CurrentTenant() principal: AuthenticatedUser,
    @Body(new ZodValidationPipe(createSalesOrderRequestSchema)) input: CreateSalesOrderRequest,
  ) {
    return this.sales.create(principal, input);
  }

  @Patch(':id')
  update(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updateSalesOrderRequestSchema)) input: UpdateSalesOrderRequest,
  ) {
    return this.sales.update(principal, id, input);
  }

  @Post(':id/confirm')
  @HttpCode(HttpStatus.OK)
  confirm(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(confirmSalesOrderRequestSchema)) input: ConfirmSalesOrderRequest,
  ) {
    return this.sales.confirm(principal, id, input);
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(@CurrentTenant() principal: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.sales.cancel(principal, id);
  }
}
