import {
  Body,
  Controller,
  Get,
  Injectable,
  Module,
  HttpStatus,
  NotFoundException,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import {
  CreateProductRequest,
  createProductRequestSchema,
  ImportProductsRequest,
  importProductsRequestSchema,
  UpdateProductRequest,
  updateProductRequestSchema,
  uuidSchema,
} from '@kommex/contracts';
import { and, desc, eq, isNotNull, or } from 'drizzle-orm';
import { AuditModule, AuditService } from '../audit/audit.module';
import { DomainError, ZodValidationPipe } from '../common/http';
import { toDecimal } from '../common/numeric';
import { DatabaseService } from '../database/database.service';
import { auditEvents, products } from '../database/schema';
import { assertPermission, assertPrivilegedFieldChanges, AuthenticatedUser } from '../identity/identity.module';
import {
  computeSuggestedMinimum,
  loadSalesVelocity,
  resolveEffectiveMinimum,
  resolveMinimumStockMode,
  SALES_LOOKBACK_DAYS,
} from '../inventory/replenishment';
import { priceFromMarkup } from '../pricing/markup';
import { CurrentTenant } from '../tenants/tenants.module';
import { ProductDeleteController, DeleteProductService } from './delete-product';
import { ProductPackagesController } from './packages.controller';
import { buildProductTemplate } from './product-import';

import { CatalogService } from './catalog.service';

@Controller('products')
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Get()
  list(@CurrentTenant() principal: AuthenticatedUser) {
    return this.catalog.list(principal.organizationId);
  }

  @Get('import-template')
  importTemplate(@CurrentTenant() _principal: AuthenticatedUser) {
    return buildProductTemplate();
  }

  @Get('export')
  exportProducts(@CurrentTenant() principal: AuthenticatedUser) {
    return this.catalog.exportProducts(principal.organizationId);
  }

  @Post('import')
  importProducts(
    @CurrentTenant() principal: AuthenticatedUser,
    @Body(new ZodValidationPipe(importProductsRequestSchema)) input: ImportProductsRequest,
  ) {
    return this.catalog.importProducts(principal, input);
  }

  @Get(':id')
  detail(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) productId: string,
  ) {
    return this.catalog.detail(principal.organizationId, productId);
  }

  @Post('reprice')
  reprice(@CurrentTenant() principal: AuthenticatedUser) {
    return this.catalog.reprice(principal);
  }

  @Post()
  create(
    @CurrentTenant() principal: AuthenticatedUser,
    @Body(new ZodValidationPipe(createProductRequestSchema)) input: CreateProductRequest,
  ) {
    return this.catalog.create(principal, input);
  }

  @Patch(':id')
  update(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) productId: string,
    @Body(new ZodValidationPipe(updateProductRequestSchema)) input: UpdateProductRequest,
  ) {
    return this.catalog.update(principal, productId, input);
  }
}
