import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module';
import { PurchaseReturnsController, SalesReturnsController } from './returns.controller';
import { ReturnsService } from './returns.service';

@Module({
  imports: [AuditModule],
  controllers: [SalesReturnsController, PurchaseReturnsController],
  providers: [ReturnsService],
})
export class ReturnsModule {}
