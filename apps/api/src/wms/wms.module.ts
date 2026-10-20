import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { WmsController } from './wms.controller';
import { WmsPickingService } from './wms.picking';
import { WmsQueryService } from './wms.queries';
import { WmsService } from './wms.service';
import { WmsShipmentService } from './wms.shipment';

@Module({
  imports: [AuditModule],
  controllers: [WmsController],
  providers: [WmsQueryService, WmsPickingService, WmsShipmentService, WmsService],
  exports: [WmsService],
})
export class WmsModule {}

export { WmsService };
