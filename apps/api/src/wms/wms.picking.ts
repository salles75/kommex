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

async function resolvePickingLine(
  tx: AppTransaction,
  organizationId: string,
  taskId: string,
  productId: string,
  scannedCode: string,
  product: { sku: string; barcode: string | null },
  mode: 'pick' | 'check',
) {
  const rows = await tx
    .select({
      id: pickingTaskItems.id,
      pickedQuantity: pickingTaskItems.pickedQuantity,
      requestedQuantity: pickingTaskItems.requestedQuantity,
      checkedQuantity: pickingTaskItems.checkedQuantity,
      locationCode: warehouseLocations.code,
      expiresOn: pickingTaskItems.expiresOn,
    })
    .from(pickingTaskItems)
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
        eq(pickingTaskItems.productId, productId),
      ),
    );
  if (rows.length === 0) {
    throw new DomainError('Product is not part of this picking task', HttpStatus.NOT_FOUND);
  }
  const locationMatch = rows.some((row) => row.locationCode === scannedCode);
  if (product.sku !== scannedCode && product.barcode !== scannedCode && !locationMatch) {
    throw new DomainError(
      'Scanned code does not match product SKU or barcode',
      HttpStatus.CONFLICT,
      undefined,
      'SCAN_MISMATCH',
    );
  }
  const line = choosePickingLine(
    rows.map((row) => ({ ...row, locationCode: row.locationCode ?? null })),
    scannedCode,
    mode,
  );
  if (!line) {
    throw new DomainError('Product is not part of this picking task', HttpStatus.NOT_FOUND);
  }
  return line;
}

@Injectable()
export class WmsPickingService {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  async createPickingTask(principal: AuthenticatedUser, input: CreatePickingTaskRequest) {
    assertPermission(principal, 'wms.picking.create');

    return this.database.db.transaction(async (tx) => {
      const order = await tx.query.salesOrders.findFirst({
        where: and(
          eq(salesOrders.organizationId, principal.organizationId),
          eq(salesOrders.id, input.salesOrderId),
        ),
      });

      if (!order) {
        throw new DomainError('Sales order not found', HttpStatus.NOT_FOUND);
      }

      if (order.status !== 'CONFIRMED' && order.status !== 'PICKING') {
        throw new DomainError(
          'Only confirmed sales orders can have picking tasks',
          HttpStatus.CONFLICT,
        );
      }

      const existingTask = await tx.query.pickingTasks.findFirst({
        where: and(
          eq(pickingTasks.organizationId, principal.organizationId),
          eq(pickingTasks.salesOrderId, input.salesOrderId),
          sql`${pickingTasks.status} != 'CANCELED'`,
        ),
      });

      if (existingTask) {
        return existingTask;
      }

      await lockActiveWarehouse(tx, principal.organizationId, input.warehouseId);

      const task = (
        await tx
          .insert(pickingTasks)
          .values({
            organizationId: principal.organizationId,
            salesOrderId: input.salesOrderId,
            warehouseId: input.warehouseId,
            assignedTo: input.assignedTo,
            assignedAt: input.assignedTo ? new Date() : null,
            notes: input.notes,
            createdBy: principal.userId,
          })
          .returning()
      )[0]!;

      const orderItems = await tx
        .select({
          productId: salesOrderItems.productId,
          quantity: salesOrderItems.quantity,
          sku: products.sku,
          barcode: products.barcode,
        })
        .from(salesOrderItems)
        .innerJoin(
          products,
          and(
            eq(products.organizationId, salesOrderItems.organizationId),
            eq(products.id, salesOrderItems.productId),
          ),
        )
        .where(
          and(
            eq(salesOrderItems.organizationId, principal.organizationId),
            eq(salesOrderItems.salesOrderId, input.salesOrderId),
          ),
        );

      const lines = await buildPickingLines(
        tx,
        principal.organizationId,
        input.warehouseId,
        orderItems.map((item) => ({
          productId: item.productId,
          quantity: item.quantity,
          sku: item.sku,
          ean: item.barcode,
        })),
      );
      if (lines.length > 0) {
        await tx.insert(pickingTaskItems).values(
          lines.map((line) => ({
            organizationId: principal.organizationId,
            pickingTaskId: task.id,
            productId: line.productId,
            locationId: line.locationId,
            lotCode: line.lotCode,
            expiresOn: line.expiresOn,
            requestedQuantity: line.quantity,
            sku: line.sku,
            ean: line.ean,
          })),
        );
      }

      await tx
        .update(salesOrders)
        .set({ status: 'PICKING', updatedAt: new Date() })
        .where(
          and(
            eq(salesOrders.organizationId, principal.organizationId),
            eq(salesOrders.id, input.salesOrderId),
          ),
        );

      await tx.insert(auditEvents).values(
        this.audit.event({
          organizationId: principal.organizationId,
          actorUserId: principal.userId,
          action: 'picking_task.created',
          entityType: 'picking_task',
          entityId: task.id,
        }),
      );

      return { ...task, number: task.number };
    });
  }

  async startPicking(principal: AuthenticatedUser, taskId: string) {
    assertPermission(principal, 'wms.picking.execute');

    return this.database.db.transaction(async (tx) => {
      const locked = await tx.execute(sql`
        select id from picking_tasks
        where organization_id = ${principal.organizationId} and id = ${taskId}
        for update
      `);
      if (locked.rowCount !== 1) {
        throw new DomainError('Picking task not found', HttpStatus.NOT_FOUND);
      }

      const task = await tx.query.pickingTasks.findFirst({
        where: and(
          eq(pickingTasks.organizationId, principal.organizationId),
          eq(pickingTasks.id, taskId),
        ),
      });

      if (!task) {
        throw new DomainError('Picking task not found', HttpStatus.NOT_FOUND);
      }

      if (task.status !== 'PENDING') {
        throw new DomainError(
          'Only pending picking tasks can be started',
          HttpStatus.CONFLICT,
        );
      }

      await tx
        .update(pickingTasks)
        .set({
          status: 'IN_PROGRESS',
          startedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(pickingTasks.organizationId, principal.organizationId),
            eq(pickingTasks.id, taskId),
          ),
        );

      await tx.insert(auditEvents).values(
        this.audit.event({
          organizationId: principal.organizationId,
          actorUserId: principal.userId,
          action: 'picking_task.started',
          entityType: 'picking_task',
          entityId: taskId,
        }),
      );

      return { success: true };
    });
  }

  async scanAndPick(
    principal: AuthenticatedUser,
    taskId: string,
    input: ScanAndPickItemRequest,
  ) {
    assertPermission(principal, 'wms.picking.execute');

    return this.database.db.transaction(async (tx) => {
      const task = await tx.query.pickingTasks.findFirst({
        where: and(
          eq(pickingTasks.organizationId, principal.organizationId),
          eq(pickingTasks.id, taskId),
        ),
      });

      if (!task) {
        throw new DomainError('Picking task not found', HttpStatus.NOT_FOUND);
      }

      if (task.status !== 'IN_PROGRESS') {
        throw new DomainError(
          'Only in-progress picking tasks can have items scanned',
          HttpStatus.CONFLICT,
        );
      }

      const product = await tx.query.products.findFirst({
        where: and(
          eq(products.organizationId, principal.organizationId),
          eq(products.id, input.productId),
        ),
      });

      if (!product) {
        throw new DomainError('Product not found', HttpStatus.NOT_FOUND);
      }

      const item = await resolvePickingLine(
        tx,
        principal.organizationId,
        taskId,
        input.productId,
        input.scannedCode,
        product,
        'pick',
      );

      const newPickedQuantity = toDecimal(item.pickedQuantity).plus(input.quantity);
      const requestedQuantity = toDecimal(item.requestedQuantity);

      if (newPickedQuantity.greaterThan(requestedQuantity.times(1.1))) {
        throw new DomainError(
          'Picked quantity exceeds 110% of requested quantity',
          HttpStatus.CONFLICT,
          undefined,
          'EXCESSIVE_QUANTITY',
        );
      }

      await tx
        .update(pickingTaskItems)
        .set({
          pickedQuantity: newPickedQuantity.toFixed(4),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(pickingTaskItems.organizationId, principal.organizationId),
            eq(pickingTaskItems.id, item.id),
          ),
        );

      return {
        productId: input.productId,
        pickedQuantity: Number(newPickedQuantity),
        requestedQuantity: Number(requestedQuantity),
      };
    });
  }

  async completePicking(
    principal: AuthenticatedUser,
    taskId: string,
    input: CompletePickingTaskRequest,
  ) {
    assertPermission(principal, 'wms.picking.execute');

    return this.database.db.transaction(async (tx) => {
      const locked = await tx.execute(sql`
        select id from picking_tasks
        where organization_id = ${principal.organizationId} and id = ${taskId}
        for update
      `);
      if (locked.rowCount !== 1) {
        throw new DomainError('Picking task not found', HttpStatus.NOT_FOUND);
      }

      const task = await tx.query.pickingTasks.findFirst({
        where: and(
          eq(pickingTasks.organizationId, principal.organizationId),
          eq(pickingTasks.id, taskId),
        ),
      });

      if (!task) {
        throw new DomainError('Picking task not found', HttpStatus.NOT_FOUND);
      }

      if (task.status !== 'IN_PROGRESS') {
        throw new DomainError(
          'Only in-progress picking tasks can be completed',
          HttpStatus.CONFLICT,
        );
      }

      const items = await tx
        .select({
          pickedQuantity: pickingTaskItems.pickedQuantity,
          trackStock: products.trackStock,
        })
        .from(pickingTaskItems)
        .innerJoin(
          products,
          and(
            eq(products.organizationId, pickingTaskItems.organizationId),
            eq(products.id, pickingTaskItems.productId),
          ),
        )
        .where(
          and(
            eq(pickingTaskItems.organizationId, principal.organizationId),
            eq(pickingTaskItems.pickingTaskId, taskId),
          ),
        );

      const hasAnyPicked = items.some(
        (item) => item.trackStock && toDecimal(item.pickedQuantity).greaterThan(0),
      );

      if (!hasAnyPicked) {
        throw new DomainError(
          'Cannot complete picking without scanning any items',
          HttpStatus.CONFLICT,
          'https://kommex.local/problems/nothing-picked',
          'NOTHING_PICKED',
        );
      }

      await tx
        .update(pickingTasks)
        .set({
          status: 'COMPLETED',
          completedAt: new Date(),
          notes: input.notes || task.notes,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(pickingTasks.organizationId, principal.organizationId),
            eq(pickingTasks.id, taskId),
          ),
        );

      await tx.insert(auditEvents).values(
        this.audit.event({
          organizationId: principal.organizationId,
          actorUserId: principal.userId,
          action: 'picking_task.completed',
          entityType: 'picking_task',
          entityId: taskId,
        }),
      );

      return { success: true };
    });
  }

  async scanAndCheck(
    principal: AuthenticatedUser,
    taskId: string,
    input: ScanAndCheckItemRequest,
  ) {
    assertPermission(principal, 'wms.picking.execute');

    return this.database.db.transaction(async (tx) => {
      const task = await tx.query.pickingTasks.findFirst({
        where: and(
          eq(pickingTasks.organizationId, principal.organizationId),
          eq(pickingTasks.id, taskId),
        ),
      });

      if (!task) {
        throw new DomainError('Picking task not found', HttpStatus.NOT_FOUND);
      }

      if (task.status !== 'COMPLETED') {
        throw new DomainError(
          'Only completed picking tasks can be checked',
          HttpStatus.CONFLICT,
        );
      }

      const product = await tx.query.products.findFirst({
        where: and(
          eq(products.organizationId, principal.organizationId),
          eq(products.id, input.productId),
        ),
      });

      if (!product) {
        throw new DomainError('Product not found', HttpStatus.NOT_FOUND);
      }

      const item = await resolvePickingLine(
        tx,
        principal.organizationId,
        taskId,
        input.productId,
        input.scannedCode,
        product,
        'check',
      );

      const newCheckedQuantity = toDecimal(item.checkedQuantity).plus(input.quantity);
      const pickedQuantity = toDecimal(item.pickedQuantity);

      // Conference requires exact match: reject any checked > picked
      if (newCheckedQuantity.greaterThan(pickedQuantity)) {
        throw new DomainError(
          'Checked quantity exceeds picked quantity',
          HttpStatus.CONFLICT,
          'https://kommex.local/problems/conference-excess',
          'CONFERENCE_EXCESS',
        );
      }

      await tx
        .update(pickingTaskItems)
        .set({
          checkedQuantity: newCheckedQuantity.toFixed(4),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(pickingTaskItems.organizationId, principal.organizationId),
            eq(pickingTaskItems.id, item.id),
          ),
        );

      return {
        productId: input.productId,
        checkedQuantity: Number(newCheckedQuantity),
        pickedQuantity: Number(pickedQuantity),
      };
    });
  }

  async completeCheck(
    principal: AuthenticatedUser,
    taskId: string,
    input: CompleteCheckRequest,
  ) {
    assertPermission(principal, 'wms.picking.execute');

    return this.database.db.transaction(async (tx) => {
      const locked = await tx.execute(sql`
        select id from picking_tasks
        where organization_id = ${principal.organizationId} and id = ${taskId}
        for update
      `);
      if (locked.rowCount !== 1) {
        throw new DomainError('Picking task not found', HttpStatus.NOT_FOUND);
      }

      const task = await tx.query.pickingTasks.findFirst({
        where: and(
          eq(pickingTasks.organizationId, principal.organizationId),
          eq(pickingTasks.id, taskId),
        ),
      });

      if (!task) {
        throw new DomainError('Picking task not found', HttpStatus.NOT_FOUND);
      }

      if (task.status !== 'COMPLETED') {
        throw new DomainError(
          'Only completed picking tasks can be checked',
          HttpStatus.CONFLICT,
        );
      }

      const items = await tx
        .select({
          pickedQuantity: pickingTaskItems.pickedQuantity,
          checkedQuantity: pickingTaskItems.checkedQuantity,
          trackStock: products.trackStock,
        })
        .from(pickingTaskItems)
        .innerJoin(
          products,
          and(
            eq(products.organizationId, pickingTaskItems.organizationId),
            eq(products.id, pickingTaskItems.productId),
          ),
        )
        .where(
          and(
            eq(pickingTaskItems.organizationId, principal.organizationId),
            eq(pickingTaskItems.pickingTaskId, taskId),
          ),
        );

      // Validate all tracked items have been checked and match picked quantities
      for (const item of items) {
        if (!item.trackStock) continue;

        const picked = toDecimal(item.pickedQuantity);
        const checked = toDecimal(item.checkedQuantity);

        if (checked.lessThanOrEqualTo(0)) {
          throw new DomainError(
            'All items must be checked before completing conference',
            HttpStatus.CONFLICT,
            'https://kommex.local/problems/nothing-checked',
            'NOTHING_CHECKED',
          );
        }

        // Check for shortage (checked < picked)
        if (checked.lessThan(picked)) {
          throw new DomainError(
            'Conference shortage detected: checked quantity is less than picked',
            HttpStatus.CONFLICT,
            'https://kommex.local/problems/conference-shortage',
            'CONFERENCE_SHORTAGE',
          );
        }

        // Check for excess (checked > picked) - conference must be exact match
        if (checked.greaterThan(picked)) {
          throw new DomainError(
            'Conference excess detected: checked quantity exceeds picked',
            HttpStatus.CONFLICT,
            'https://kommex.local/problems/conference-excess',
            'CONFERENCE_EXCESS',
          );
        }
      }

      await tx
        .update(pickingTasks)
        .set({
          status: 'CHECKED',
          checkedAt: new Date(),
          notes: input.notes || task.notes,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(pickingTasks.organizationId, principal.organizationId),
            eq(pickingTasks.id, taskId),
          ),
        );

      await tx.insert(auditEvents).values(
        this.audit.event({
          organizationId: principal.organizationId,
          actorUserId: principal.userId,
          action: 'picking_task.checked',
          entityType: 'picking_task',
          entityId: taskId,
        }),
      );

      return { success: true };
    });
  }

  async cancelPickingTask(
    principal: AuthenticatedUser,
    taskId: string,
    input: CancelPickingTaskRequest,
  ) {
    assertPermission(principal, 'wms.picking.cancel');

    return this.database.db.transaction(async (tx) => {
      const locked = await tx.execute(sql`
        select id from picking_tasks
        where organization_id = ${principal.organizationId} and id = ${taskId}
        for update
      `);
      if (locked.rowCount !== 1) {
        throw new DomainError('Picking task not found', HttpStatus.NOT_FOUND);
      }

      const task = await tx.query.pickingTasks.findFirst({
        where: and(
          eq(pickingTasks.organizationId, principal.organizationId),
          eq(pickingTasks.id, taskId),
        ),
      });

      if (!task) {
        throw new DomainError('Picking task not found', HttpStatus.NOT_FOUND);
      }

      if (task.status === 'COMPLETED') {
        throw new DomainError(
          'Completed picking tasks cannot be canceled',
          HttpStatus.CONFLICT,
        );
      }

      if (task.status === 'CANCELED') {
        return { success: true, idempotent: true };
      }

      await tx
        .update(pickingTasks)
        .set({
          status: 'CANCELED',
          canceledAt: new Date(),
          notes: input.reason,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(pickingTasks.organizationId, principal.organizationId),
            eq(pickingTasks.id, taskId),
          ),
        );

      await tx
        .update(salesOrders)
        .set({ status: 'CONFIRMED', updatedAt: new Date() })
        .where(
          and(
            eq(salesOrders.organizationId, principal.organizationId),
            eq(salesOrders.id, task.salesOrderId),
          ),
        );

      await tx.insert(auditEvents).values(
        this.audit.event({
          organizationId: principal.organizationId,
          actorUserId: principal.userId,
          action: 'picking_task.canceled',
          entityType: 'picking_task',
          entityId: taskId,
          payload: { reason: input.reason },
        }),
      );

      return { success: true, idempotent: false };
    });
  }
}
