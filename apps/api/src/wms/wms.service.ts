import { HttpStatus, Injectable } from '@nestjs/common';
import Decimal from 'decimal.js';
import { and, eq, sql } from 'drizzle-orm';
import {
  CancelPickingTaskRequest,
  CompleteCheckRequest,
  CompletePickingTaskRequest,
  CreatePickingTaskRequest,
  CreateShipmentRequest,
  ScanAndCheckItemRequest,
  ScanAndPickItemRequest,
} from '@kommex/contracts';
import { AuditService } from '../audit/audit.module';
import { DomainError } from '../common/http';
import { toDecimal } from '../common/numeric';
import { DatabaseService } from '../database/database.service';
import {
  auditEvents,
  pickingTaskItems,
  pickingTasks,
  products,
  stockBalances,
  stockPositions,
  salesOrderItems,
  salesOrders,
  shipments,
  users,
  warehouses,
  warehouseLocations,
} from '../database/schema';
import { AuthenticatedUser } from '../identity/identity.module';
import { assertPermission } from '../identity/permissions';
import {
  AppTransaction,
  consumeReservation,
  lockActiveWarehouse,
  recordMovement,
} from '../inventory/inventory.ledger';
import { buildPickingLines, choosePickingLine, orderPickingStops } from './picking-route';
import { buildWarehouseAlerts, buildWarehouseKpis } from './warehouse-alerts';
import { WmsPickingService } from './wms.picking';
import { WmsQueryService } from './wms.queries';
import { WmsShipmentService } from './wms.shipment';

@Injectable()
export class WmsService {
  constructor(
    private readonly queries: WmsQueryService,
    private readonly picking: WmsPickingService,
    private readonly shipments: WmsShipmentService,
  ) {}

  async warehouseOverview(organizationId: string) {
    return this.queries.warehouseOverview(organizationId);
  }

  async listPickingTasks(organizationId: string, status?: string) {
    return this.queries.listPickingTasks(organizationId, status);
  }

  async getPickingTask(organizationId: string, taskId: string) {
    return this.queries.getPickingTask(organizationId, taskId);
  }

  async createPickingTask(principal: AuthenticatedUser, input: CreatePickingTaskRequest) {
    return this.picking.createPickingTask(principal, input);
  }

  async startPicking(principal: AuthenticatedUser, taskId: string) {
    return this.picking.startPicking(principal, taskId);
  }

  async scanAndPick(
    principal: AuthenticatedUser,
    taskId: string,
    input: ScanAndPickItemRequest,
  ) {
    return this.picking.scanAndPick(principal, taskId, input);
  }

  async completePicking(
    principal: AuthenticatedUser,
    taskId: string,
    input: CompletePickingTaskRequest,
  ) {
    return this.picking.completePicking(principal, taskId, input);
  }

  async scanAndCheck(
    principal: AuthenticatedUser,
    taskId: string,
    input: ScanAndCheckItemRequest,
  ) {
    return this.picking.scanAndCheck(principal, taskId, input);
  }

  async completeCheck(
    principal: AuthenticatedUser,
    taskId: string,
    input: CompleteCheckRequest,
  ) {
    return this.picking.completeCheck(principal, taskId, input);
  }

  async cancelPickingTask(
    principal: AuthenticatedUser,
    taskId: string,
    input: CancelPickingTaskRequest,
  ) {
    return this.picking.cancelPickingTask(principal, taskId, input);
  }

  async createShipment(principal: AuthenticatedUser, input: CreateShipmentRequest) {
    return this.shipments.createShipment(principal, input);
  }
}
