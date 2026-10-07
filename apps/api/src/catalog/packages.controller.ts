import { Body, Controller, Delete, Get, Param, Post, Query } from '@nestjs/common';
import {
  CreateProductPackageRequest,
  createProductPackageRequestSchema,
  uuidSchema,
} from '@kommex/contracts';
import { and, eq } from 'drizzle-orm';

import { ZodValidationPipe } from '../common/http';
import { databaseDecimal } from '../common/numeric';
import { DatabaseService } from '../database/database.service';
import { productPackages } from '../database/schema';
import { assertPermission, type AuthenticatedUser } from '../identity/identity.module';
import { CurrentTenant } from '../tenants/tenants.module';

@Controller('product-packages')
export class ProductPackagesController {
  constructor(private readonly database: DatabaseService) {}

  @Get()
  list(
    @CurrentTenant() principal: AuthenticatedUser,
    @Query('barcode') barcode?: string,
    @Query('productId') productId?: string,
  ) {
    const filters = [eq(productPackages.organizationId, principal.organizationId)];
    if (barcode) filters.push(eq(productPackages.barcode, barcode));
    if (productId) filters.push(eq(productPackages.productId, productId));
    return this.database.db
      .select()
      .from(productPackages)
      .where(and(...filters));
  }

  @Post()
  create(
    @CurrentTenant() principal: AuthenticatedUser,
    @Body(new ZodValidationPipe(createProductPackageRequestSchema))
    input: CreateProductPackageRequest,
  ) {
    assertPermission(principal, 'catalog.privileged_fields');
    return this.database.db
      .insert(productPackages)
      .values({
        organizationId: principal.organizationId,
        productId: input.productId,
        name: input.name,
        factor: databaseDecimal(input.factor, 'factor'),
        barcode: input.barcode,
      })
      .returning();
  }

  @Delete(':id')
  remove(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) packageId: string,
  ) {
    assertPermission(principal, 'catalog.privileged_fields');
    return this.database.db
      .delete(productPackages)
      .where(
        and(
          eq(productPackages.organizationId, principal.organizationId),
          eq(productPackages.id, packageId),
        ),
      )
      .returning();
  }
}
