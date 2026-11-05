import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Injectable,
  Module,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApplyPriceListMarkupRequest,
  applyPriceListMarkupRequestSchema,
  CreatePriceListRequest,
  createPriceListRequestSchema,
  ResolvePriceQuery,
  resolvePriceQuerySchema,
  UpdatePriceListRequest,
  updatePriceListRequestSchema,
  uuidSchema,
} from '@kommex/contracts';
import Decimal from 'decimal.js';
import { and, desc, eq, getTableColumns, inArray, isNotNull, ne, sql } from 'drizzle-orm';
import { AuditModule, AuditService } from '../audit/audit.module';
import { DomainError, ZodValidationPipe } from '../common/http';
import { databaseDecimal } from '../common/numeric';
import { priceFromMarkup } from './markup';
import { quoteProfit } from './profit';
import { SalePreviewController } from './sale-preview.controller';
import { DatabaseService } from '../database/database.service';
import {
  auditEvents,
  priceListItems,
  priceLists,
  productPackages,
  products,
} from '../database/schema';
import {
  assertPermission,
  assertPrivilegedFieldChanges,
  AuthenticatedUser,
  can,
} from '../identity/identity.module';
import { resolveUnitPrice } from './price-resolve';
import { quoteSaleUnitPrice } from './sale-price';
import { CurrentTenant } from '../tenants/tenants.module';
import { PriceBreaksController } from './breaks.controller';

import { PricingService } from './pricing.service';

@Controller('pricing')
export class PricingController {
  constructor(private readonly pricing: PricingService) {}

  @Get('resolve')
  resolve(
    @CurrentTenant() principal: AuthenticatedUser,
    @Query(new ZodValidationPipe(resolvePriceQuerySchema)) query: ResolvePriceQuery,
  ) {
    return this.pricing.resolve(principal, query);
  }

  @Get('lists')
  list(@CurrentTenant() principal: AuthenticatedUser) {
    return this.pricing.list(principal.organizationId);
  }

  @Get('lists/:id')
  detail(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
  ) {
    return this.pricing.detail(principal.organizationId, id);
  }

  @Post('lists')
  create(
    @CurrentTenant() principal: AuthenticatedUser,
    @Body(new ZodValidationPipe(createPriceListRequestSchema)) input: CreatePriceListRequest,
  ) {
    return this.pricing.create(principal, input);
  }

  @Post('lists/:id/apply-markup')
  applyMarkup(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Body(new ZodValidationPipe(applyPriceListMarkupRequestSchema))
    input: ApplyPriceListMarkupRequest,
  ) {
    return this.pricing.applyMarkup(principal, id, input);
  }

  @Patch('lists/:id')
  update(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Body(new ZodValidationPipe(updatePriceListRequestSchema)) input: UpdatePriceListRequest,
  ) {
    return this.pricing.update(principal, id, input);
  }
}
