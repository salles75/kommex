import { HttpStatus, Injectable } from '@nestjs/common';
import {
  CreatePurchaseOrderRequest,
  ReceivePurchaseRequest,
  UpdatePurchaseOrderRequest,
} from '@kommex/contracts';
import { and, desc, eq, getTableColumns, inArray, sql } from 'drizzle-orm';
import { AuditService } from '../audit/audit.module';
import { createPayable } from '../finance/record-titles';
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
import { applyPositionDelta } from '../inventory/inventory.ledger';
import { queueMarketplaceStock } from '../marketplace/stock-outbox';
import { suggestPutawayLocation } from '../inventory/putaway';
import { loadSalesVelocity, SALES_LOOKBACK_DAYS } from '../inventory/replenishment';
import { buildPurchaseDraft } from './build-purchase-draft';

const INVALID_TRANSITION = 'https://kommex.local/problems/invalid-purchase-order-transition';

type PurchaseOrderWithNames = typeof purchaseOrders.$inferSelect & {
  supplierName: string;
  warehouseName: string;
};
type PurchaseOrderItemWithProduct = typeof purchaseOrderItems.$inferSelect & {
  productName: string;
  sku: string;
  barcode: string | null;
};

function assertCanChangeStatus(principal: AuthenticatedUser): void {
  assertPermission(principal, 'purchases.status');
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
        barcode: products.barcode,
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

      const { lines, total } = await buildPurchaseDraft(tx, principal.organizationId, input);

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

  async update(
    principal: AuthenticatedUser,
    orderId: string,
    input: UpdatePurchaseOrderRequest,
  ) {
    await this.database.db.transaction(async (tx) => {
      await this.lockOrder(tx, principal.organizationId, orderId);
      const order = await tx.query.purchaseOrders.findFirst({
        where: and(
          eq(purchaseOrders.organizationId, principal.organizationId),
          eq(purchaseOrders.id, orderId),
        ),
      });
      if (!order) throw new DomainError('Purchase order not found', HttpStatus.NOT_FOUND);
      if (order.status !== 'DRAFT') {
        throw new DomainError(
          'Only draft purchase orders can be edited',
          HttpStatus.CONFLICT,
          INVALID_TRANSITION,
        );
      }
      const { lines, total } = await buildPurchaseDraft(tx, principal.organizationId, input);
      await tx
        .delete(purchaseOrderItems)
        .where(
          and(
            eq(purchaseOrderItems.organizationId, principal.organizationId),
            eq(purchaseOrderItems.purchaseOrderId, orderId),
          ),
        );
      await tx.insert(purchaseOrderItems).values(
        lines.map((line) => ({
          organizationId: principal.organizationId,
          purchaseOrderId: orderId,
          ...line,
        })),
      );
      await tx
        .update(purchaseOrders)
        .set({
          supplierId: input.supplierId,
          warehouseId: input.warehouseId,
          notes: input.notes ?? null,
          total: total.toFixed(4),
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
          action: 'purchase_order.updated',
          entityType: 'purchase_order',
          entityId: orderId,
        }),
      );
    });
    return this.detail(principal.organizationId, orderId);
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

  async receive(
    principal: AuthenticatedUser,
    orderId: string,
    placements: ReceivePurchaseRequest['placements'] = [],
  ) {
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
      const productIds = new Set(items.map((item) => item.productId));
      const placementByProduct = new Map<string, string>();
      for (const placement of placements ?? []) {
        if (!productIds.has(placement.productId)) {
          throw new DomainError(
            'O endereço informado não corresponde a um item deste pedido.',
            HttpStatus.CONFLICT,
          );
        }
        placementByProduct.set(placement.productId, placement.locationCode.trim());
      }
      const productIdList = [...productIds];
      const velocity = await loadSalesVelocity(tx, principal.organizationId, productIdList);
      const selectedProducts = productIdList.length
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
                inArray(products.id, productIdList),
              ),
            )
        : [];
      const productById = new Map(selectedProducts.map((product) => [product.id, product]));
      const currentBalances = productIdList.length
        ? await tx
            .select()
            .from(stockBalances)
            .where(
              and(
                eq(stockBalances.organizationId, principal.organizationId),
                eq(stockBalances.warehouseId, order.warehouseId),
                inArray(stockBalances.productId, productIdList),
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
        const placedCode = placementByProduct.get(item.productId);
        let locationId = current?.locationId ?? null;
        if (placedCode) {
          const confirmed = locations.find(
            (location) => location.code.localeCompare(placedCode, 'pt-BR', { sensitivity: 'accent' }) === 0,
          );
          if (!confirmed) {
            throw new DomainError(
              `Endereço ${placedCode} não existe neste depósito.`,
              HttpStatus.CONFLICT,
            );
          }
          locationId = confirmed.id;
          const onShelf =
            occupancy.get(confirmed.id)?.find((occupant) => occupant.productId === item.productId)
              ?.quantity ?? 0;
          await assertLocationAccepts(
            tx,
            principal.organizationId,
            order.warehouseId,
            locationId,
            item.productId,
            onShelf + Number(item.quantity),
          );
        } else if (locationId) {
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
        await queueMarketplaceStock(tx, principal.organizationId, item.productId);
        if (locationId) {
          const occupants = occupancy.get(locationId) ?? [];
          const existingOccupant = occupants.find(
            (occupant) => occupant.productId === item.productId,
          );
          const recordedQuantity = placedCode
            ? (occupants.find((occupant) => occupant.productId === item.productId)?.quantity ?? 0) +
              Number(item.quantity)
            : quantityToPlace;
          if (existingOccupant) {
            existingOccupant.quantity = recordedQuantity;
          } else {
            occupants.push({ productId: item.productId, quantity: recordedQuantity });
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
        if (locationId) {
          await applyPositionDelta(tx, {
            organizationId: principal.organizationId,
            warehouseId: order.warehouseId,
            productId: item.productId,
            locationId,
            lotCode: item.lotCode,
            expiresOn: item.expiresOn,
            delta: item.quantity,
          });
        }
        await tx.insert(inventoryMovements).values({
          organizationId: principal.organizationId,
          warehouseId: order.warehouseId,
          productId: item.productId,
          locationId,
          lotCode: item.lotCode,
          expiresOn: item.expiresOn,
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
      await createPayable(tx, {
        organizationId: principal.organizationId,
        supplierId: order.supplierId,
        purchaseOrderId: order.id,
        amount: order.total,
      });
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
