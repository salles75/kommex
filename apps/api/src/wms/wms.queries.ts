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

@Injectable()
export class WmsQueryService {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  async warehouseOverview(organizationId: string) {
    const [balances, positions, tasks] = await Promise.all([
      this.database.db
        .select({
          productId: stockBalances.productId,
          productName: products.name,
          sku: products.sku,
          warehouseId: stockBalances.warehouseId,
          warehouseName: warehouses.name,
          quantity: stockBalances.quantity,
          minimumStock: products.minimumStock,
          maximumStock: products.maximumStock,
          locationId: stockBalances.locationId,
        })
        .from(stockBalances)
        .innerJoin(
          products,
          and(
            eq(products.organizationId, stockBalances.organizationId),
            eq(products.id, stockBalances.productId),
          ),
        )
        .innerJoin(
          warehouses,
          and(
            eq(warehouses.organizationId, stockBalances.organizationId),
            eq(warehouses.id, stockBalances.warehouseId),
          ),
        )
        .where(eq(stockBalances.organizationId, organizationId)),
      this.database.db
        .select({
          productId: stockPositions.productId,
          productName: products.name,
          sku: products.sku,
          warehouseId: stockPositions.warehouseId,
          warehouseName: warehouses.name,
          locationCode: warehouseLocations.code,
          lotCode: stockPositions.lotCode,
          expiresOn: stockPositions.expiresOn,
          quantity: stockPositions.quantity,
        })
        .from(stockPositions)
        .innerJoin(
          products,
          and(
            eq(products.organizationId, stockPositions.organizationId),
            eq(products.id, stockPositions.productId),
          ),
        )
        .innerJoin(
          warehouses,
          and(
            eq(warehouses.organizationId, stockPositions.organizationId),
            eq(warehouses.id, stockPositions.warehouseId),
          ),
        )
        .innerJoin(
          warehouseLocations,
          and(
            eq(warehouseLocations.organizationId, stockPositions.organizationId),
            eq(warehouseLocations.id, stockPositions.locationId),
          ),
        )
        .where(eq(stockPositions.organizationId, organizationId)),
      this.database.db
        .select({
          status: pickingTasks.status,
          warehouseName: warehouses.name,
          assignedToName: users.name,
        })
        .from(pickingTasks)
        .innerJoin(
          warehouses,
          and(
            eq(warehouses.organizationId, pickingTasks.organizationId),
            eq(warehouses.id, pickingTasks.warehouseId),
          ),
        )
        .leftJoin(users, eq(users.id, pickingTasks.assignedTo))
        .where(eq(pickingTasks.organizationId, organizationId)),
    ]);
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(
      new Date(),
    );
    return {
      alerts: buildWarehouseAlerts({ balances, positions, today }).slice(0, 50),
      kpis: buildWarehouseKpis(tasks),
    };
  }

  async listPickingTasks(organizationId: string, status?: string) {
    const conditions = [eq(pickingTasks.organizationId, organizationId)];
    if (status) {
      conditions.push(eq(pickingTasks.status, status as any));
    }

    const tasks = await this.database.db
      .select({
        id: pickingTasks.id,
        number: pickingTasks.number,
        salesOrderId: pickingTasks.salesOrderId,
        warehouseId: pickingTasks.warehouseId,
        warehouseName: warehouses.name,
        status: pickingTasks.status,
        assignedTo: pickingTasks.assignedTo,
        assignedToName: users.name,
        assignedAt: pickingTasks.assignedAt,
        startedAt: pickingTasks.startedAt,
        completedAt: pickingTasks.completedAt,
        canceledAt: pickingTasks.canceledAt,
        notes: pickingTasks.notes,
        createdBy: pickingTasks.createdBy,
        createdAt: pickingTasks.createdAt,
        updatedAt: pickingTasks.updatedAt,
        replicaSyncedAt: pickingTasks.replicaSyncedAt,
      })
      .from(pickingTasks)
      .innerJoin(
        warehouses,
        and(
          eq(warehouses.organizationId, pickingTasks.organizationId),
          eq(warehouses.id, pickingTasks.warehouseId),
        ),
      )
      .leftJoin(users, eq(users.id, pickingTasks.assignedTo))
      .where(and(...conditions))
      .orderBy(pickingTasks.createdAt);

    return tasks.map((task) => ({
      ...task,
      assignedToName: task.assignedToName ?? null,
      assignedAt: task.assignedAt?.toISOString() ?? null,
      startedAt: task.startedAt?.toISOString() ?? null,
      completedAt: task.completedAt?.toISOString() ?? null,
      canceledAt: task.canceledAt?.toISOString() ?? null,
      createdAt: task.createdAt.toISOString(),
      updatedAt: task.updatedAt.toISOString(),
      replicaSyncedAt: task.replicaSyncedAt?.toISOString() ?? null,
    }));
  }

  async getPickingTask(organizationId: string, taskId: string) {
    const task = await this.database.db.query.pickingTasks.findFirst({
      where: and(eq(pickingTasks.organizationId, organizationId), eq(pickingTasks.id, taskId)),
    });

    if (!task) {
      throw new DomainError('Picking task not found', HttpStatus.NOT_FOUND);
    }

    const [items, warehouse, assignedUser, createdUser] = await Promise.all([
      this.database.db
        .select({
          id: pickingTaskItems.id,
          productId: pickingTaskItems.productId,
          productName: products.name,
          sku: pickingTaskItems.sku,
          ean: pickingTaskItems.ean,
          locationId: pickingTaskItems.locationId,
          locationCode: warehouseLocations.code,
          lotCode: pickingTaskItems.lotCode,
          expiresOn: pickingTaskItems.expiresOn,
          grossWeight: products.grossWeight,
          requestedQuantity: pickingTaskItems.requestedQuantity,
          pickedQuantity: pickingTaskItems.pickedQuantity,
          checkedQuantity: pickingTaskItems.checkedQuantity,
        })
        .from(pickingTaskItems)
        .innerJoin(
          products,
          and(
            eq(products.organizationId, pickingTaskItems.organizationId),
            eq(products.id, pickingTaskItems.productId),
          ),
        )
        .leftJoin(
          warehouseLocations,
          and(
            eq(warehouseLocations.organizationId, pickingTaskItems.organizationId),
            eq(warehouseLocations.id, pickingTaskItems.locationId),
          ),
        )
        .where(
          and(
            eq(pickingTaskItems.organizationId, organizationId),
            eq(pickingTaskItems.pickingTaskId, taskId),
          ),
        ),
      this.database.db.query.warehouses.findFirst({
        columns: { name: true },
        where: and(
          eq(warehouses.organizationId, organizationId),
          eq(warehouses.id, task.warehouseId),
        ),
      }),
      task.assignedTo
        ? this.database.db.query.users.findFirst({
            columns: { name: true },
            where: eq(users.id, task.assignedTo),
          })
        : Promise.resolve(undefined),
      this.database.db.query.users.findFirst({
        columns: { name: true },
        where: eq(users.id, task.createdBy),
      }),
    ]);

    return {
      ...task,
      warehouseName: warehouse!.name,
      assignedToName: assignedUser?.name ?? null,
      createdByName: createdUser?.name ?? null,
      assignedAt: task.assignedAt?.toISOString() ?? null,
      startedAt: task.startedAt?.toISOString() ?? null,
      completedAt: task.completedAt?.toISOString() ?? null,
      canceledAt: task.canceledAt?.toISOString() ?? null,
      createdAt: task.createdAt.toISOString(),
      updatedAt: task.updatedAt.toISOString(),
      items: orderPickingStops(
        items.map((item) => ({
          ...item,
          sku: item.sku ?? null,
          ean: item.ean ?? null,
          locationCode: item.locationCode ?? null,
          lotCode: item.lotCode || null,
          expiresOn: item.expiresOn ?? null,
          grossWeight: item.grossWeight == null ? null : Number(item.grossWeight),
          sortWeight:
            (item.grossWeight == null ? 0 : Number(item.grossWeight)) * Number(item.requestedQuantity),
          requestedQuantity: Number(item.requestedQuantity),
          pickedQuantity: Number(item.pickedQuantity),
          checkedQuantity: Number(item.checkedQuantity),
        })),
      ).map(({ sortWeight: _sortWeight, ...item }) => item),
    };
  }
}
