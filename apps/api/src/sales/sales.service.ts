import { HttpStatus, Injectable } from '@nestjs/common';
import { CreateSalesOrderRequest } from '@kommex/contracts';
import Decimal from 'decimal.js';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { AuditService } from '../audit/audit.module';
import { DomainError } from '../common/http';
import { CreditService } from '../credit/credit.module';
import { DatabaseService } from '../database/database.service';
import {
  auditEvents,
  customers,
  priceLists,
  pickingTaskItems,
  pickingTasks,
  products,
  salesOrderItems,
  salesOrders,
  warehouses,
} from '../database/schema';
import { AuthenticatedUser } from '../identity/identity.module';
import { assertPermission, can } from '../identity/permissions';
import {
  applyOnHandDelta,
  AppTransaction,
  consumeReservation,
  lockActiveWarehouse,
  recordMovement,
  releaseReservation,
  reserveStock,
} from '../inventory/inventory.ledger';
import { resolveUnitPrice } from '../pricing/price-resolve';
import { decideSaleUnitPrice } from '../pricing/sale-price';

@Injectable()
export class SalesService {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
    private readonly credit: CreditService,
  ) {}

  async list(organizationId: string) {
    const orders = await this.database.db
      .select()
      .from(salesOrders)
      .where(eq(salesOrders.organizationId, organizationId))
      .orderBy(desc(salesOrders.createdAt));
    if (!orders.length) return [];
    const items = await this.database.db
      .select()
      .from(salesOrderItems)
      .where(
        and(
          eq(salesOrderItems.organizationId, organizationId),
          inArray(
            salesOrderItems.salesOrderId,
            orders.map((order) => order.id),
          ),
        ),
      );
    return orders.map(({ organizationId: _organizationId, ...order }) => ({
      ...order,
      total: Number(order.total),
      confirmedAt: order.confirmedAt?.toISOString() ?? null,
      canceledAt: order.canceledAt?.toISOString() ?? null,
      createdAt: order.createdAt.toISOString(),
      updatedAt: order.updatedAt.toISOString(),
      items: items
        .filter((item) => item.salesOrderId === order.id)
        .map(({ organizationId: _itemOrganizationId, ...item }) => ({
          ...item,
          quantity: Number(item.quantity),
          unitPrice: Number(item.unitPrice),
          lineTotal: Number(item.lineTotal),
        })),
    }));
  }

  async detail(organizationId: string, orderId: string) {
    const order = (
      await this.database.db
        .select()
        .from(salesOrders)
        .where(and(eq(salesOrders.organizationId, organizationId), eq(salesOrders.id, orderId)))
        .limit(1)
    )[0];
    if (!order) {
      throw new DomainError('Sales order not found', HttpStatus.NOT_FOUND);
    }

    const [items, customer, warehouse, priceList] = await Promise.all([
      this.database.db
        .select({
          id: salesOrderItems.id,
          productId: salesOrderItems.productId,
          productName: products.name,
          quantity: salesOrderItems.quantity,
          unitPrice: salesOrderItems.unitPrice,
          lineTotal: salesOrderItems.lineTotal,
          createdAt: salesOrderItems.createdAt,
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
            eq(salesOrderItems.organizationId, organizationId),
            eq(salesOrderItems.salesOrderId, orderId),
          ),
        ),
      order.customerId
        ? this.database.db.query.customers.findFirst({
            columns: { name: true },
            where: and(
              eq(customers.organizationId, organizationId),
              eq(customers.id, order.customerId),
            ),
          })
        : Promise.resolve(undefined),
      this.database.db.query.warehouses.findFirst({
        columns: { name: true },
        where: and(
          eq(warehouses.organizationId, organizationId),
          eq(warehouses.id, order.warehouseId),
        ),
      }),
      order.priceListId
        ? this.database.db.query.priceLists.findFirst({
            columns: { name: true },
            where: and(
              eq(priceLists.organizationId, organizationId),
              eq(priceLists.id, order.priceListId),
            ),
          })
        : Promise.resolve(undefined),
    ]);

    const { organizationId: _organizationId, ...serializedOrder } = order;
    return {
      ...serializedOrder,
      customerName: customer?.name ?? null,
      warehouseName: warehouse?.name ?? null,
      priceListName: priceList?.name ?? null,
      total: Number(order.total),
      createdAt: order.createdAt.toISOString(),
      updatedAt: order.updatedAt.toISOString(),
      confirmedAt: order.confirmedAt?.toISOString() ?? null,
      canceledAt: order.canceledAt?.toISOString() ?? null,
      items: items.map((item) => ({
        ...item,
        quantity: Number(item.quantity),
        unitPrice: Number(item.unitPrice),
        lineTotal: Number(item.lineTotal),
        createdAt: item.createdAt.toISOString(),
      })),
    };
  }

  async create(principal: AuthenticatedUser, input: CreateSalesOrderRequest) {
    const productIds = input.items.map((item) => item.productId);
    if (new Set(productIds).size !== productIds.length) {
      throw new DomainError('Each product may appear only once in an order');
    }

    return this.database.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(
        hashtext(${principal.organizationId}), hashtext(${input.idempotencyKey})
      )`);
      const existing = await tx.query.salesOrders.findFirst({
        where: and(
          eq(salesOrders.organizationId, principal.organizationId),
          eq(salesOrders.idempotencyKey, input.idempotencyKey),
        ),
      });
      if (existing) return { ...existing, total: Number(existing.total), idempotent: true };

      await lockActiveWarehouse(tx, principal.organizationId, input.warehouseId);

      const selectedProducts = await tx
        .select({
          id: products.id,
          price: products.price,
          minimumPrice: products.minimumPrice,
          trackStock: products.trackStock,
        })
        .from(products)
        .where(
          and(
            eq(products.organizationId, principal.organizationId),
            eq(products.active, true),
            inArray(products.id, productIds),
          ),
        );
      if (selectedProducts.length !== productIds.length) {
        throw new DomainError('One or more products were not found', HttpStatus.NOT_FOUND);
      }
      const productById = new Map(selectedProducts.map((product) => [product.id, product]));

      const lines = [];
      const authorizedDiscounts: Array<{
        productId: string;
        listUnitPrice: string;
        unitPrice: string;
        discountPercent: string;
      }> = [];
      let snapshotPriceListId: string | null = input.priceListId ?? null;
      for (const item of input.items) {
        const resolved = await resolveUnitPrice(tx, principal.organizationId, {
          productId: item.productId,
          customerId: input.customerId,
          priceListId: input.priceListId,
        });
        const priced = decideSaleUnitPrice({
          canOverrideDiscount: can(principal, 'pricing.discount.override'),
          resolvedUnitPrice: resolved.unitPrice,
          requestedUnitPrice: item.unitPrice,
          minimumPrice: resolved.minimumPrice,
          maxDiscountPercent: resolved.maxDiscountPercent,
          productId: item.productId,
        });
        if (priced.authorizedOverride) {
          authorizedDiscounts.push({
            productId: item.productId,
            listUnitPrice: priced.listUnitPrice.toFixed(4),
            unitPrice: priced.unitPrice.toFixed(4),
            discountPercent: priced.discountPercent.toFixed(4),
          });
        }
        if (!snapshotPriceListId && resolved.priceListId) {
          snapshotPriceListId = resolved.priceListId;
        }
        const lineTotal = priced.unitPrice.mul(item.quantity);
        lines.push({
          productId: item.productId,
          quantity: new Decimal(item.quantity).toFixed(4),
          unitPrice: priced.unitPrice.toFixed(4),
          lineTotal: lineTotal.toFixed(4),
          trackStock: productById.get(item.productId)!.trackStock,
        });
      }
      const total = lines.reduce((sum, line) => sum.plus(line.lineTotal), new Decimal(0));
      if (total.greaterThan('999999999999999.9999')) {
        throw new DomainError('Order total exceeds the supported monetary limit');
      }

      if (input.customerId) {
        await this.credit.assertOrderAllowed(tx, principal.organizationId, input.customerId, total);
      }

      const order = (
        await tx
          .insert(salesOrders)
          .values({
            organizationId: principal.organizationId,
            warehouseId: input.warehouseId,
            customerId: input.customerId,
            priceListId: snapshotPriceListId,
            idempotencyKey: input.idempotencyKey,
            total: total.toFixed(4),
            createdBy: principal.userId,
          })
          .returning()
      )[0]!;

      const tracked = [...lines]
        .filter((line) => line.trackStock)
        .sort((left, right) => left.productId.localeCompare(right.productId));
      for (const line of tracked) {
        await reserveStock(tx, {
          organizationId: principal.organizationId,
          warehouseId: input.warehouseId,
          productId: line.productId,
          quantity: line.quantity,
        });
      }
      if (tracked.length) {
        await tx
          .update(salesOrders)
          .set({ reserved: true, updatedAt: new Date() })
          .where(
            and(
              eq(salesOrders.organizationId, principal.organizationId),
              eq(salesOrders.id, order.id),
            ),
          );
        order.reserved = true;
      }

      const insertedItems = await tx
        .insert(salesOrderItems)
        .values(
          lines.map((line) => ({
            organizationId: principal.organizationId,
            salesOrderId: order.id,
            productId: line.productId,
            quantity: line.quantity,
            unitPrice: line.unitPrice,
            lineTotal: line.lineTotal,
          })),
        )
        .returning();
      await tx.insert(auditEvents).values(
        this.audit.event({
          organizationId: principal.organizationId,
          actorUserId: principal.userId,
          action: 'sales_order.created',
          entityType: 'sales_order',
          entityId: order.id,
        }),
      );
      if (authorizedDiscounts.length) {
        await tx.insert(auditEvents).values(
          this.audit.event({
            organizationId: principal.organizationId,
            actorUserId: principal.userId,
            action: 'sales_order.discount_authorized',
            entityType: 'sales_order',
            entityId: order.id,
            payload: { lines: authorizedDiscounts },
          }),
        );
      }
      return {
        ...order,
        total: Number(order.total),
        items: insertedItems.map((item) => ({
          ...item,
          quantity: Number(item.quantity),
          unitPrice: Number(item.unitPrice),
          lineTotal: Number(item.lineTotal),
        })),
        idempotent: false,
      };
    });
  }

  async confirm(principal: AuthenticatedUser, orderId: string) {
    return this.database.db.transaction(async (tx) => {
      const locked = await tx.execute(sql`
        select id from sales_orders
        where organization_id = ${principal.organizationId} and id = ${orderId}
        for update
      `);
      if (locked.rowCount !== 1) {
        throw new DomainError('Sales order not found', HttpStatus.NOT_FOUND);
      }
      const order = await tx.query.salesOrders.findFirst({
        where: and(
          eq(salesOrders.organizationId, principal.organizationId),
          eq(salesOrders.id, orderId),
        ),
      });
      if (!order) throw new DomainError('Sales order not found', HttpStatus.NOT_FOUND);
      if (order.status === 'CONFIRMED') {
        return { ...order, total: Number(order.total), idempotent: true };
      }
      if (order.status !== 'DRAFT') {
        throw new DomainError(
          'Only draft sales orders can be confirmed',
          HttpStatus.CONFLICT,
          'https://kommex.local/problems/invalid-sales-order-transition',
        );
      }

      if (order.customerId) {
        await this.credit.assertOrderAllowed(
          tx,
          principal.organizationId,
          order.customerId,
          order.total,
        );
      }

      await lockActiveWarehouse(tx, principal.organizationId, order.warehouseId);
      const items = await tx
        .select({
          productId: salesOrderItems.productId,
          quantity: salesOrderItems.quantity,
          trackStock: products.trackStock,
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
            eq(salesOrderItems.salesOrderId, order.id),
          ),
        )
        .orderBy(salesOrderItems.productId);

      for (const item of items) {
        if (!item.trackStock) continue;
        
        // No fluxo WMS (reserved=true), a confirmação mantém a reserva
        // A baixa de estoque ocorre apenas na expedição (createShipment)
        if (order.reserved) {
          // Pedido com reserva: não consumir agora, apenas confirmar
          // A reserva já existe desde o create() e será consumida no ship
          continue;
        }
        
        // Fluxo direto sem WMS (reserved=false): baixa imediata
        await applyOnHandDelta(tx, {
          organizationId: principal.organizationId,
          warehouseId: order.warehouseId,
          productId: item.productId,
          delta: new Decimal(item.quantity).negated(),
        });
        
        await recordMovement(tx, {
          organizationId: principal.organizationId,
          warehouseId: order.warehouseId,
          productId: item.productId,
          type: 'SALE',
          quantity: new Decimal(item.quantity).negated(),
          idempotencyKey: `sales-order:${order.id}:${item.productId}`,
          reason: `Sales order ${order.id} confirmed`,
          referenceId: order.id,
          createdBy: principal.userId,
        });
      }

      const confirmed = (
        await tx
          .update(salesOrders)
          .set({
            status: 'CONFIRMED',
            confirmedAt: new Date(),
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(salesOrders.organizationId, principal.organizationId),
              eq(salesOrders.id, order.id),
            ),
          )
          .returning()
      )[0]!;
      await tx.insert(auditEvents).values(
        this.audit.event({
          organizationId: principal.organizationId,
          actorUserId: principal.userId,
          action: 'sales_order.confirmed',
          entityType: 'sales_order',
          entityId: order.id,
        }),
      );

      // Criar picking task automaticamente se houver reserva (fluxo WMS)
      if (confirmed.reserved) {
        await this.createPickingTaskForOrder(tx, principal, confirmed);
      }

      return { ...confirmed, total: Number(confirmed.total), idempotent: false };
    });
  }

  private async createPickingTaskForOrder(
    tx: AppTransaction,
    principal: AuthenticatedUser,
    order: typeof salesOrders.$inferSelect,
  ) {
    // Verificar se já existe picking task ativa para este pedido
    const existingTask = await tx.query.pickingTasks.findFirst({
      where: and(
        eq(pickingTasks.organizationId, principal.organizationId),
        eq(pickingTasks.salesOrderId, order.id),
        sql`${pickingTasks.status} != 'CANCELED'`,
      ),
    });

    if (existingTask) {
      // Já existe tarefa ativa, não criar duplicata
      return;
    }

    const task = (
      await tx
        .insert(pickingTasks)
        .values({
          organizationId: principal.organizationId,
          salesOrderId: order.id,
          warehouseId: order.warehouseId,
          notes: 'Tarefa criada automaticamente na confirmação',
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
          eq(salesOrderItems.salesOrderId, order.id),
        ),
      );

    await tx.insert(pickingTaskItems).values(
      orderItems.map((item) => ({
        organizationId: principal.organizationId,
        pickingTaskId: task.id,
        productId: item.productId,
        requestedQuantity: item.quantity,
        sku: item.sku,
        ean: item.barcode,
      })),
    );

    await tx
      .update(salesOrders)
      .set({ status: 'PICKING', updatedAt: new Date() })
      .where(
        and(
          eq(salesOrders.organizationId, principal.organizationId),
          eq(salesOrders.id, order.id),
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
  }

  async cancel(principal: AuthenticatedUser, orderId: string) {
    return this.database.db.transaction(async (tx) => {
      const locked = await tx.execute(sql`
        select id from sales_orders
        where organization_id = ${principal.organizationId} and id = ${orderId}
        for update
      `);
      if (locked.rowCount !== 1) {
        throw new DomainError('Sales order not found', HttpStatus.NOT_FOUND);
      }
      const order = await tx.query.salesOrders.findFirst({
        where: and(
          eq(salesOrders.organizationId, principal.organizationId),
          eq(salesOrders.id, orderId),
        ),
      });
      if (!order) throw new DomainError('Sales order not found', HttpStatus.NOT_FOUND);
      if (order.status === 'CANCELED') {
        return { ...order, total: Number(order.total), idempotent: true };
      }
      if (order.status !== 'DRAFT') {
        throw new DomainError(
          'Only draft sales orders can be canceled',
          HttpStatus.CONFLICT,
          'https://kommex.local/problems/invalid-sales-order-transition',
        );
      }
      assertPermission(principal, 'sales.cancel');

      if (order.reserved) {
        const items = await tx
          .select({
            productId: salesOrderItems.productId,
            quantity: salesOrderItems.quantity,
            trackStock: products.trackStock,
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
              eq(salesOrderItems.salesOrderId, order.id),
            ),
          )
          .orderBy(salesOrderItems.productId);
        for (const item of items) {
          if (!item.trackStock) continue;
          await releaseReservation(tx, {
            organizationId: principal.organizationId,
            warehouseId: order.warehouseId,
            productId: item.productId,
            quantity: item.quantity,
          });
        }
      }

      const canceled = (
        await tx
          .update(salesOrders)
          .set({
            status: 'CANCELED',
            reserved: false,
            canceledBy: principal.userId,
            canceledAt: new Date(),
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(salesOrders.organizationId, principal.organizationId),
              eq(salesOrders.id, order.id),
            ),
          )
          .returning()
      )[0]!;
      await tx.insert(auditEvents).values(
        this.audit.event({
          organizationId: principal.organizationId,
          actorUserId: principal.userId,
          action: 'sales_order.canceled',
          entityType: 'sales_order',
          entityId: order.id,
        }),
      );
      return { ...canceled, total: Number(canceled.total), idempotent: false };
    });
  }
}
