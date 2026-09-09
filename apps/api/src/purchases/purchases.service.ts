import { HttpStatus, Injectable } from '@nestjs/common';
import { CreatePurchaseOrderRequest } from '@kommex/contracts';
import Decimal from 'decimal.js';
import { and, desc, eq, getTableColumns, inArray, sql } from 'drizzle-orm';
import { AuditService } from '../audit/audit.module';
import { DomainError } from '../common/http';
import { DatabaseService } from '../database/database.service';
import {
  auditEvents,
  inventoryMovements,
  products,
  purchaseOrderItems,
  purchaseOrders,
  stockBalances,
  suppliers,
  warehouses,
} from '../database/schema';
import { AuthenticatedUser } from '../identity/identity.module';
import { assertPermission } from '../identity/permissions';
import {
  assertLocationAccepts,
  loadActiveLocations,
  loadWarehouseOccupants,
  withOccupancy,
} from '../inventory/inventory.locations';
import { suggestPutawayLocation } from '../inventory/putaway';
import { loadSalesVelocity, SALES_LOOKBACK_DAYS } from '../inventory/replenishment';

const MAX_NUMERIC = new Decimal('999999999999999.9999');
const INVALID_TRANSITION = 'https://kommex.local/problems/invalid-purchase-order-transition';

type PurchaseOrderWithNames = typeof purchaseOrders.$inferSelect & {
  supplierName: string;
  warehouseName: string;
};
type PurchaseOrderItemWithProduct = typeof purchaseOrderItems.$inferSelect & {
  productName: string;
  sku: string;
};

function assertCanChangeStatus(principal: AuthenticatedUser): void {
  assertPermission(principal, 'purchases.status');
}

function databaseDecimal(value: number, field: string): string {
  const decimal = new Decimal(value.toString());
  if (decimal.decimalPlaces() > 4) {
    throw new DomainError(`${field} supports at most 4 decimal places`);
  }
  if (decimal.abs().greaterThan(MAX_NUMERIC)) {
    throw new DomainError(`${field} exceeds the supported numeric limit`);
  }
  return decimal.toFixed(4);
}

function serializePurchaseOrder(
  order: PurchaseOrderWithNames,
  items: PurchaseOrderItemWithProduct[],
) {
  const { organizationId: _organizationId, nfeXmlSha256: _nfeXmlSha256, ...purchaseOrder } = order;
  return {
    ...purchaseOrder,
    total: Number(order.total),
    nfeIssuedAt: order.nfeIssuedAt?.toISOString() ?? null,
    approvedAt: order.approvedAt?.toISOString() ?? null,
    receivedAt: order.receivedAt?.toISOString() ?? null,
    canceledAt: order.canceledAt?.toISOString() ?? null,
    createdAt: order.createdAt.toISOString(),
    updatedAt: order.updatedAt.toISOString(),
    items: items.map(({ organizationId: _itemOrganizationId, purchaseOrderId, ...item }) => ({
      ...item,
      quantity: Number(item.quantity),
      unitCost: Number(item.unitCost),
      lineTotal: Number(item.lineTotal),
      createdAt: item.createdAt.toISOString(),
    })),
  };
}

@Injectable()
export class PurchasesService {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  private async load(organizationId: string, orderId?: string) {
    const orders = await this.database.db
      .select({
        ...getTableColumns(purchaseOrders),
        supplierName: suppliers.name,
        warehouseName: warehouses.name,
      })
      .from(purchaseOrders)
      .innerJoin(
        suppliers,
        and(
          eq(suppliers.organizationId, purchaseOrders.organizationId),
          eq(suppliers.id, purchaseOrders.supplierId),
        ),
      )
      .innerJoin(
        warehouses,
        and(
          eq(warehouses.organizationId, purchaseOrders.organizationId),
          eq(warehouses.id, purchaseOrders.warehouseId),
        ),
      )
      .where(
        orderId
          ? and(eq(purchaseOrders.organizationId, organizationId), eq(purchaseOrders.id, orderId))
          : eq(purchaseOrders.organizationId, organizationId),
      )
      .orderBy(desc(purchaseOrders.createdAt));

    if (!orders.length) {
      return [];
    }

    const items = await this.database.db
      .select({
        ...getTableColumns(purchaseOrderItems),
        productName: products.name,
        sku: products.sku,
      })
      .from(purchaseOrderItems)
      .innerJoin(
        products,
        and(
          eq(products.organizationId, purchaseOrderItems.organizationId),
          eq(products.id, purchaseOrderItems.productId),
        ),
      )
      .where(
        and(
          eq(purchaseOrderItems.organizationId, organizationId),
          inArray(
            purchaseOrderItems.purchaseOrderId,
            orders.map((order) => order.id),
          ),
        ),
      )
      .orderBy(purchaseOrderItems.productId);

    return orders.map((order) =>
      serializePurchaseOrder(
        order,
        items.filter((item) => item.purchaseOrderId === order.id),
      ),
    );
  }

  list(organizationId: string) {
    return this.load(organizationId);
  }

  async detail(organizationId: string, orderId: string) {
    const order = (await this.load(organizationId, orderId))[0];
    if (!order) {
      throw new DomainError('Purchase order not found', HttpStatus.NOT_FOUND);
    }
    return order;
  }

  async create(
    principal: AuthenticatedUser,
    input: CreatePurchaseOrderRequest,
    extras?: {
      nfeAccessKey?: string;
      nfeNumber?: string;
      nfeSeries?: string;
      nfeIssuedAt?: Date | null;
      nfeXmlSha256?: string;
    },
  ) {
    const result = await this.database.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(
        hashtext(${principal.organizationId}), hashtext(${input.idempotencyKey})
      )`);
      const existing = await tx.query.purchaseOrders.findFirst({
        columns: { id: true },
        where: and(
          eq(purchaseOrders.organizationId, principal.organizationId),
          eq(purchaseOrders.idempotencyKey, input.idempotencyKey),
        ),
      });
      if (existing) {
        return { id: existing.id, idempotent: true };
      }

      const supplier = await tx.query.suppliers.findFirst({
        where: and(
          eq(suppliers.organizationId, principal.organizationId),
          eq(suppliers.id, input.supplierId),
        ),
      });
      if (!supplier) {
        throw new DomainError('Supplier not found', HttpStatus.NOT_FOUND);
      }
      if (supplier.status !== 'ACTIVE') {
        throw new DomainError('Supplier must be active', HttpStatus.CONFLICT);
      }

      const warehouse = await tx.query.warehouses.findFirst({
        where: and(
          eq(warehouses.organizationId, principal.organizationId),
          eq(warehouses.id, input.warehouseId),
        ),
      });
      if (!warehouse) {
        throw new DomainError('Warehouse not found', HttpStatus.NOT_FOUND);
      }
      if (!warehouse.active) {
        throw new DomainError('Warehouse must be active', HttpStatus.CONFLICT);
      }

      const productIds = input.items.map((item) => item.productId);
      const selectedProducts = await tx
        .select({
          id: products.id,
          kind: products.kind,
          status: products.status,
        })
        .from(products)
        .where(
          and(
            eq(products.organizationId, principal.organizationId),
            inArray(products.id, productIds),
          ),
        );
      if (selectedProducts.length !== productIds.length) {
        throw new DomainError('One or more products were not found', HttpStatus.NOT_FOUND);
      }
      if (selectedProducts.some((product) => product.status !== 'ACTIVE')) {
        throw new DomainError('All products must be active', HttpStatus.CONFLICT);
      }
      if (selectedProducts.some((product) => product.kind === 'SERVICE')) {
        throw new DomainError('Service items cannot be purchased');
      }

      const lines = input.items.map((item) => {
        const quantity = databaseDecimal(item.quantity, 'quantity');
        const unitCost = databaseDecimal(item.unitCost, 'unitCost');
        // Financial policy: each line is rounded half-up to the database scale.
        const lineTotal = new Decimal(quantity)
          .mul(unitCost)
          .toDecimalPlaces(4, Decimal.ROUND_HALF_UP);
        if (lineTotal.greaterThan(MAX_NUMERIC)) {
          throw new DomainError('lineTotal exceeds the supported monetary limit');
        }
        return {
          productId: item.productId,
          quantity,
          unitCost,
          lineTotal: lineTotal.toFixed(4),
        };
      });
      const total = lines.reduce((sum, line) => sum.plus(line.lineTotal), new Decimal(0));
      if (total.greaterThan(MAX_NUMERIC)) {
        throw new DomainError('Purchase order total exceeds the supported monetary limit');
      }

      const order = (
        await tx
          .insert(purchaseOrders)
          .values({
            organizationId: principal.organizationId,
            supplierId: input.supplierId,
            warehouseId: input.warehouseId,
            idempotencyKey: input.idempotencyKey,
            total: total.toFixed(4),
            notes: input.notes,
            nfeAccessKey: extras?.nfeAccessKey,
            nfeNumber: extras?.nfeNumber,
            nfeSeries: extras?.nfeSeries,
            nfeIssuedAt: extras?.nfeIssuedAt,
            nfeXmlSha256: extras?.nfeXmlSha256,
            createdBy: principal.userId,
          })
          .returning({ id: purchaseOrders.id })
      )[0]!;
      await tx.insert(purchaseOrderItems).values(
        lines.map((line) => ({
          organizationId: principal.organizationId,
          purchaseOrderId: order.id,
          ...line,
        })),
      );
      await tx.insert(auditEvents).values(
        this.audit.event({
          organizationId: principal.organizationId,
          actorUserId: principal.userId,
          action: 'purchase_order.created',
          entityType: 'purchase_order',
          entityId: order.id,
        }),
      );
      return { id: order.id, idempotent: false };
    });

    return {
      ...(await this.detail(principal.organizationId, result.id)),
      idempotent: result.idempotent,
    };
  }

  async approve(principal: AuthenticatedUser, orderId: string) {
    assertCanChangeStatus(principal);
    const idempotent = await this.database.db.transaction(async (tx) => {
      await this.lockOrder(tx, principal.organizationId, orderId);
      const order = await tx.query.purchaseOrders.findFirst({
        where: and(
          eq(purchaseOrders.organizationId, principal.organizationId),
          eq(purchaseOrders.id, orderId),
        ),
      });
      if (!order) {
        throw new DomainError('Purchase order not found', HttpStatus.NOT_FOUND);
      }
      if (order.status === 'APPROVED' || order.status === 'RECEIVED') {
        return true;
      }
      if (order.status === 'CANCELED') {
        throw new DomainError(
          'Canceled purchase orders cannot be approved',
          HttpStatus.CONFLICT,
          INVALID_TRANSITION,
        );
      }

      await tx
        .update(purchaseOrders)
        .set({
          status: 'APPROVED',
          approvedBy: principal.userId,
          approvedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(purchaseOrders.organizationId, principal.organizationId),
            eq(purchaseOrders.id, orderId),
          ),
        );
      await tx.insert(auditEvents).values(
        this.audit.event({
          organizationId: principal.organizationId,
          actorUserId: principal.userId,
          action: 'purchase_order.approved',
          entityType: 'purchase_order',
          entityId: orderId,
        }),
      );
      return false;
    });
    return { ...(await this.detail(principal.organizationId, orderId)), idempotent };
  }

  async receive(principal: AuthenticatedUser, orderId: string) {
    assertCanChangeStatus(principal);
    const idempotent = await this.database.db.transaction(async (tx) => {
      await this.lockOrder(tx, principal.organizationId, orderId);
      const order = await tx.query.purchaseOrders.findFirst({
        where: and(
          eq(purchaseOrders.organizationId, principal.organizationId),
          eq(purchaseOrders.id, orderId),
        ),
      });
      if (!order) {
        throw new DomainError('Purchase order not found', HttpStatus.NOT_FOUND);
      }
      if (order.status === 'RECEIVED') {
        return true;
      }
      if (order.status !== 'APPROVED') {
        throw new DomainError(
          'Only approved purchase orders can be received',
          HttpStatus.CONFLICT,
          INVALID_TRANSITION,
        );
      }

      const warehouse = await tx.execute(sql`
        select id from warehouses
        where organization_id = ${principal.organizationId}
          and id = ${order.warehouseId}
          and active = true
        for update
      `);
      if (warehouse.rowCount !== 1) {
        throw new DomainError('Warehouse must be active', HttpStatus.CONFLICT);
      }

      const items = await tx
        .select()
        .from(purchaseOrderItems)
        .where(
          and(
            eq(purchaseOrderItems.organizationId, principal.organizationId),
            eq(purchaseOrderItems.purchaseOrderId, orderId),
          ),
        )
        .orderBy(purchaseOrderItems.productId);

      const locations = await loadActiveLocations(tx, principal.organizationId, order.warehouseId);
      const occupancy = await loadWarehouseOccupants(
        tx,
        principal.organizationId,
        order.warehouseId,
      );
      const productIds = items.map((item) => item.productId);
      const velocity = await loadSalesVelocity(tx, principal.organizationId, productIds);
      const selectedProducts = productIds.length
        ? await tx
            .select({
              id: products.id,
              preferredLocationId: products.preferredLocationId,
              preferredStorageType: products.preferredStorageType,
            })
            .from(products)
            .where(
              and(
                eq(products.organizationId, principal.organizationId),
                inArray(products.id, productIds),
              ),
            )
        : [];
      const productById = new Map(selectedProducts.map((product) => [product.id, product]));
      const currentBalances = productIds.length
        ? await tx
            .select()
            .from(stockBalances)
            .where(
              and(
                eq(stockBalances.organizationId, principal.organizationId),
                eq(stockBalances.warehouseId, order.warehouseId),
                inArray(stockBalances.productId, productIds),
              ),
            )
        : [];
      const balanceByProduct = new Map(
        currentBalances.map((balance) => [balance.productId, balance]),
      );

      for (const item of items) {
        const product = productById.get(item.productId);
        const current = balanceByProduct.get(item.productId);
        const quantityToPlace = Number(current?.quantity ?? 0) + Number(item.quantity);
        let locationId = current?.locationId ?? null;
        if (locationId) {
          await assertLocationAccepts(
            tx,
            principal.organizationId,
            order.warehouseId,
            locationId,
            item.productId,
            quantityToPlace,
          );
        } else {
          const suggestion = suggestPutawayLocation({
            locations: withOccupancy(locations, occupancy),
            preferredLocationId: product?.preferredLocationId,
            preferredStorageType: product?.preferredStorageType,
            averageDailySales: (velocity.get(item.productId) ?? 0) / SALES_LOOKBACK_DAYS,
            productId: item.productId,
            quantityToPlace,
          });
          locationId = suggestion.location?.id ?? null;
          if (locationId) {
            await assertLocationAccepts(
              tx,
              principal.organizationId,
              order.warehouseId,
              locationId,
              item.productId,
              quantityToPlace,
            );
          }
        }
        await tx
          .insert(stockBalances)
          .values({
            organizationId: principal.organizationId,
            warehouseId: order.warehouseId,
            productId: item.productId,
            locationId,
            quantity: item.quantity,
          })
          .onConflictDoUpdate({
            target: [
              stockBalances.organizationId,
              stockBalances.warehouseId,
              stockBalances.productId,
            ],
            set: {
              quantity: sql`${stockBalances.quantity} + excluded.quantity`,
              locationId: sql`coalesce(${stockBalances.locationId}, excluded.location_id)`,
              updatedAt: new Date(),
            },
          });
        if (locationId) {
          const occupants = occupancy.get(locationId) ?? [];
          const existingOccupant = occupants.find(
            (occupant) => occupant.productId === item.productId,
          );
          if (existingOccupant) {
            existingOccupant.quantity = quantityToPlace;
          } else {
            occupants.push({ productId: item.productId, quantity: quantityToPlace });
          }
          occupancy.set(locationId, occupants);
        }
        balanceByProduct.set(item.productId, {
          organizationId: principal.organizationId,
          warehouseId: order.warehouseId,
          productId: item.productId,
          locationId,
          quantity: quantityToPlace.toFixed(4),
          reservedQuantity: current?.reservedQuantity ?? '0',
          updatedAt: new Date(),
        });
        await tx.insert(inventoryMovements).values({
          organizationId: principal.organizationId,
          warehouseId: order.warehouseId,
          productId: item.productId,
          locationId,
          type: 'RECEIPT',
          quantity: item.quantity,
          idempotencyKey: `purchase-order:${order.id}:${item.productId}`,
          reason: `Purchase order ${order.number} received`,
          referenceId: order.id,
          createdBy: principal.userId,
        });
        // Cost policy: the latest atomically received negotiated cost becomes costPrice.
        await tx
          .update(products)
          .set({ costPrice: item.unitCost, updatedAt: new Date() })
          .where(
            and(
              eq(products.organizationId, principal.organizationId),
              eq(products.id, item.productId),
              eq(products.kind, 'PRODUCT'),
            ),
          );
      }

      await tx
        .update(purchaseOrders)
        .set({
          status: 'RECEIVED',
          receivedBy: principal.userId,
          receivedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(purchaseOrders.organizationId, principal.organizationId),
            eq(purchaseOrders.id, orderId),
          ),
        );
      await tx.insert(auditEvents).values(
        this.audit.event({
          organizationId: principal.organizationId,
          actorUserId: principal.userId,
          action: 'purchase_order.received',
          entityType: 'purchase_order',
          entityId: orderId,
        }),
      );
      return false;
    });
    return { ...(await this.detail(principal.organizationId, orderId)), idempotent };
  }

  async cancel(principal: AuthenticatedUser, orderId: string) {
    assertCanChangeStatus(principal);
    const idempotent = await this.database.db.transaction(async (tx) => {
      await this.lockOrder(tx, principal.organizationId, orderId);
      const order = await tx.query.purchaseOrders.findFirst({
        where: and(
          eq(purchaseOrders.organizationId, principal.organizationId),
          eq(purchaseOrders.id, orderId),
        ),
      });
      if (!order) {
        throw new DomainError('Purchase order not found', HttpStatus.NOT_FOUND);
      }
      if (order.status === 'CANCELED') {
        return true;
      }
      if (order.status === 'RECEIVED') {
        throw new DomainError(
          'Received purchase orders cannot be canceled',
          HttpStatus.CONFLICT,
          INVALID_TRANSITION,
        );
      }

      await tx
        .update(purchaseOrders)
        .set({
          status: 'CANCELED',
          canceledBy: principal.userId,
          canceledAt: new Date(),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(purchaseOrders.organizationId, principal.organizationId),
            eq(purchaseOrders.id, orderId),
          ),
        );
      await tx.insert(auditEvents).values(
        this.audit.event({
          organizationId: principal.organizationId,
          actorUserId: principal.userId,
          action: 'purchase_order.canceled',
          entityType: 'purchase_order',
          entityId: orderId,
        }),
      );
      return false;
    });
    return { ...(await this.detail(principal.organizationId, orderId)), idempotent };
  }

  private async lockOrder(
    tx: Parameters<Parameters<DatabaseService['db']['transaction']>[0]>[0],
    organizationId: string,
    orderId: string,
  ): Promise<void> {
    const locked = await tx.execute(sql`
      select id from purchase_orders
      where organization_id = ${organizationId} and id = ${orderId}
      for update
    `);
    if (locked.rowCount !== 1) {
      throw new DomainError('Purchase order not found', HttpStatus.NOT_FOUND);
    }
  }
}
