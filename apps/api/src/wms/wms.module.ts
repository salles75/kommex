import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { WmsController } from './wms.controller';
import { WmsService } from './wms.service';

@Module({
  imports: [AuditModule],
  controllers: [WmsController],
  providers: [WmsService],
  exports: [WmsService],
})
export class WmsModule {}

export { WmsService };
