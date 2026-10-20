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
export class WmsShipmentService {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  async createShipment(principal: AuthenticatedUser, input: CreateShipmentRequest) {
    assertPermission(principal, 'wms.shipment.create');

    return this.database.db.transaction(async (tx) => {
      // Verificar se já existe shipment para esta picking task (idempotência)
      const existingShipment = await tx.query.shipments.findFirst({
        where: and(
          eq(shipments.organizationId, principal.organizationId),
          eq(shipments.pickingTaskId, input.pickingTaskId),
        ),
      });

      if (existingShipment) {
        return {
          ...existingShipment,
          shippedAt: existingShipment.shippedAt.toISOString(),
          createdAt: existingShipment.createdAt.toISOString(),
          updatedAt: existingShipment.updatedAt.toISOString(),
          idempotent: true,
        };
      }

      const task = await tx.query.pickingTasks.findFirst({
        where: and(
          eq(pickingTasks.organizationId, principal.organizationId),
          eq(pickingTasks.id, input.pickingTaskId),
        ),
      });

      if (!task) {
        throw new DomainError('Picking task not found', HttpStatus.NOT_FOUND);
      }

      if (task.status !== 'CHECKED') {
        const pickedRows = await tx
          .select({ pickedQuantity: pickingTaskItems.pickedQuantity })
          .from(pickingTaskItems)
          .where(
            and(
              eq(pickingTaskItems.organizationId, principal.organizationId),
              eq(pickingTaskItems.pickingTaskId, input.pickingTaskId),
            ),
          );
        const hasAnyPicked = pickedRows.some((item) =>
          toDecimal(item.pickedQuantity).greaterThan(0),
        );
        if (!hasAnyPicked) {
          throw new DomainError(
            'Cannot ship without scanning any items',
            HttpStatus.CONFLICT,
            'https://kommex.local/problems/nothing-picked',
            'NOTHING_PICKED',
          );
        }
        throw new DomainError(
          'Only checked picking tasks can be shipped',
          HttpStatus.CONFLICT,
        );
      }

      const order = await tx.query.salesOrders.findFirst({
        where: and(
          eq(salesOrders.organizationId, principal.organizationId),
          eq(salesOrders.id, task.salesOrderId),
        ),
      });

      if (!order) {
        throw new DomainError('Sales order not found', HttpStatus.NOT_FOUND);
      }

      await lockActiveWarehouse(tx, principal.organizationId, task.warehouseId);

      const items = await tx
        .select({
          id: pickingTaskItems.id,
          productId: pickingTaskItems.productId,
          productName: products.name,
          locationId: pickingTaskItems.locationId,
          lotCode: pickingTaskItems.lotCode,
          expiresOn: pickingTaskItems.expiresOn,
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
            eq(pickingTaskItems.pickingTaskId, input.pickingTaskId),
          ),
        );

      // Validar que todos os itens tracked foram conferidos
      const uncheckedItems = items.filter(
        (item) => item.trackStock && toDecimal(item.checkedQuantity).lessThanOrEqualTo(0),
      );

      if (uncheckedItems.length > 0) {
        throw new DomainError(
          'Cannot ship without checking tracked items',
          HttpStatus.CONFLICT,
          'https://kommex.local/problems/nothing-checked',
          'NOTHING_CHECKED',
        );
      }

      for (const item of items) {
        if (!item.trackStock) continue;

        // Use checked quantity for consumption (conference result)
        await consumeReservation(tx, {
          organizationId: principal.organizationId,
          warehouseId: task.warehouseId,
          productId: item.productId,
          quantity: item.checkedQuantity,
          locationId: item.locationId,
          lotCode: item.lotCode,
          expiresOn: item.expiresOn,
        });

        await recordMovement(tx, {
          organizationId: principal.organizationId,
          warehouseId: task.warehouseId,
          productId: item.productId,
          locationId: item.locationId,
          lotCode: item.lotCode,
          expiresOn: item.expiresOn,
          type: 'SALE',
          quantity: new Decimal(item.checkedQuantity).negated(),
          idempotencyKey: `shipment:${input.pickingTaskId}:${item.id}`,
          reason: `Shipment for picking task ${task.number}`,
          referenceId: task.id,
          createdBy: principal.userId,
        });
      }

      const shipment = (
        await tx
          .insert(shipments)
          .values({
            organizationId: principal.organizationId,
            salesOrderId: task.salesOrderId,
            pickingTaskId: input.pickingTaskId,
            warehouseId: task.warehouseId,
            shippedBy: principal.userId,
            trackingCode: input.trackingCode,
            carrierName: input.carrierName,
            notes: input.notes,
          })
          .returning()
      )[0]!;

      await tx
        .update(salesOrders)
        .set({ status: 'SHIPPED', updatedAt: new Date() })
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
          action: 'shipment.created',
          entityType: 'shipment',
          entityId: shipment.id,
        }),
      );

      return {
        ...shipment,
        shippedAt: shipment.shippedAt.toISOString(),
        createdAt: shipment.createdAt.toISOString(),
        updatedAt: shipment.updatedAt.toISOString(),
        idempotent: false,
      };
    });
  }
}
