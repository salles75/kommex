import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { InventoryController } from './inventory.controller';
import { InventoryLocationsController, InventoryLocationsService } from './inventory.locations';
import { InventoryService } from './inventory.service';
import { InventoryTransfersController, InventoryTransfersService } from './inventory.transfers';

@Module({
  imports: [AuditModule],
  controllers: [InventoryController, InventoryTransfersController, InventoryLocationsController],
  providers: [InventoryService, InventoryTransfersService, InventoryLocationsService],
})
export class InventoryModule {}
