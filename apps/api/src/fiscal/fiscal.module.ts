import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module';
import { FiscalCertificateController, FiscalController } from './fiscal.controller';
import { FiscalService } from './fiscal.service';

export { nextFiscalNumber, sandboxAccessKey } from './fiscal.service';

@Module({
  imports: [AuditModule],
  controllers: [FiscalController, FiscalCertificateController],
  providers: [FiscalService],
})
export class FiscalModule {}
