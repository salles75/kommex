import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { PriceBreaksController } from './breaks.controller';
import { PricingController } from './pricing.controller';
import { PricingService } from './pricing.service';
import { SalePreviewController } from './sale-preview.controller';

@Module({
  imports: [AuditModule],
  controllers: [PricingController, PriceBreaksController, SalePreviewController],
  providers: [PricingService],
  exports: [PricingService],
})
export class PricingModule {}
