import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { CreditModule } from '../credit/credit.module';
import { SalesController } from './sales.controller';
import { SalesService } from './sales.service';

@Module({
  imports: [AuditModule, CreditModule],
  controllers: [SalesController],
  providers: [SalesService],
  exports: [SalesService],
})
export class SalesModule {}
