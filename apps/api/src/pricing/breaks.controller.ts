import { Body, Controller, Delete, Get, Param, Post } from '@nestjs/common';
import {
  CreatePriceBreakRequest,
  createPriceBreakRequestSchema,
  uuidSchema,
} from '@kommex/contracts';
import { and, eq } from 'drizzle-orm';

import { ZodValidationPipe } from '../common/http';
import { databaseDecimal } from '../common/numeric';
import { DatabaseService } from '../database/database.service';
import { priceQuantityBreaks } from '../database/schema';
import { assertPermission, type AuthenticatedUser } from '../identity/identity.module';
import { CurrentTenant } from '../tenants/tenants.module';

@Controller('pricing/lists/:id/breaks')
export class PriceBreaksController {
  @Get()
  list(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) priceListId: string,
  ) {
    return this.database.db
      .select()
      .from(priceQuantityBreaks)
      .where(
        and(
          eq(priceQuantityBreaks.organizationId, principal.organizationId),
          eq(priceQuantityBreaks.priceListId, priceListId),
        ),
      );
  }

  constructor(private readonly database: DatabaseService) {}

  @Post()
  create(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) priceListId: string,
    @Body(new ZodValidationPipe(createPriceBreakRequestSchema)) input: CreatePriceBreakRequest,
  ) {
    assertPermission(principal, 'pricing.write');
    return this.database.db
      .insert(priceQuantityBreaks)
      .values({
        organizationId: principal.organizationId,
        priceListId,
        productId: input.productId,
        minQuantity: databaseDecimal(input.minQuantity, 'minQuantity'),
        price: databaseDecimal(input.price, 'price'),
      })
      .returning();
  }

  @Delete(':breakId')
  remove(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) priceListId: string,
    @Param('breakId', new ZodValidationPipe(uuidSchema)) breakId: string,
  ) {
    assertPermission(principal, 'pricing.write');
    return this.database.db
      .delete(priceQuantityBreaks)
      .where(
        and(
          eq(priceQuantityBreaks.organizationId, principal.organizationId),
          eq(priceQuantityBreaks.priceListId, priceListId),
          eq(priceQuantityBreaks.id, breakId),
        ),
      )
      .returning();
  }
}
