import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Injectable,
  Module,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import {
  CreateWarehouseRequest,
  CreateInventoryMovementRequest,
  UpdateWarehouseRequest,
  createWarehouseRequestSchema,
  createInventoryMovementRequestSchema,
  updateWarehouseRequestSchema,
  uuidSchema,
} from '@kommex/contracts';
import { and, eq, inArray, ne, or, sql } from 'drizzle-orm';
import { AuditModule, AuditService } from '../audit/audit.module';
import { DomainError, ZodValidationPipe } from '../common/http';
import { DatabaseService } from '../database/database.service';
import {
  auditEvents,
  branches,
  cashRegisters,
  cashSessions,
  inventoryMovements,
  inventoryTransfers,
  products,
  purchaseOrders,
  salesOrders,
  stockBalances,
  warehouseLocations,
  warehouses,
} from '../database/schema';
import { AuthenticatedUser } from '../identity/identity.module';
import { assertPermission } from '../identity/permissions';
import { CurrentTenant } from '../tenants/tenants.module';
import {
  applyOnHandDelta,
  applyPositionDelta,
  assignStockLocation,
  lockActiveWarehouse,
} from './inventory.ledger';
import { toDecimal } from '../common/numeric';
import {
  InventoryLocationsController,
  InventoryLocationsService,
  assertLocationAccepts,
  loadActiveLocations,
  loadWarehouseOccupants,
  withOccupancy,
} from './inventory.locations';
import { InventoryTransfersController, InventoryTransfersService } from './inventory.transfers';
import { suggestPutawayLocation } from './putaway';
import {
  computeSuggestedMinimum,
  loadSalesVelocity,
  resolveEffectiveMinimum,
  SALES_LOOKBACK_DAYS,
} from './replenishment';

import { InventoryService } from './inventory.service';

@Controller('inventory')
export class InventoryController {
  constructor(private readonly inventory: InventoryService) {}

  @Get('stock')
  stock(@CurrentTenant() principal: AuthenticatedUser) {
    return this.inventory.stock(principal.organizationId);
  }

  @Get('warehouses')
  warehouses(@CurrentTenant() principal: AuthenticatedUser) {
    return this.inventory.listWarehouses(principal.organizationId);
  }

  @Post('warehouses')
  createWarehouse(
    @CurrentTenant() principal: AuthenticatedUser,
    @Body(new ZodValidationPipe(createWarehouseRequestSchema)) input: CreateWarehouseRequest,
  ) {
    return this.inventory.createWarehouse(principal, input);
  }

  @Patch('warehouses/:id')
  updateWarehouse(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) warehouseId: string,
    @Body(new ZodValidationPipe(updateWarehouseRequestSchema)) input: UpdateWarehouseRequest,
  ) {
    return this.inventory.updateWarehouse(principal, warehouseId, input);
  }

  @Post('movements')
  move(
    @CurrentTenant() principal: AuthenticatedUser,
    @Body(new ZodValidationPipe(createInventoryMovementRequestSchema))
    input: CreateInventoryMovementRequest,
  ) {
    return this.inventory.move(principal, input);
  }
}
