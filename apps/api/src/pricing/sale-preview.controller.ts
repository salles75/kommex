import { Controller, Get, Query } from '@nestjs/common';
import { SalePreviewQuery, salePreviewQuerySchema } from '@kommex/contracts';

import { ZodValidationPipe } from '../common/http';
import { type AuthenticatedUser } from '../identity/identity.module';
import { CurrentTenant } from '../tenants/tenants.module';
import { previewSalePrice } from './profit';

@Controller('pricing')
export class SalePreviewController {
  @Get('preview')
  preview(
    @CurrentTenant() _principal: AuthenticatedUser,
    @Query(new ZodValidationPipe(salePreviewQuerySchema)) query: SalePreviewQuery,
  ) {
    return previewSalePrice({
      cost: query.cost ?? null,
      markupPercent: query.markupPercent ?? null,
      price: query.price ?? null,
      minimumPrice: query.minimumPrice ?? null,
    });
  }
}
