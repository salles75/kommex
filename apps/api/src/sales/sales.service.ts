import { HttpStatus, Injectable } from '@nestjs/common';
import {
  ConfirmSalesOrderRequest,
  CreateSalesOrderRequest,
  UpdateSalesOrderRequest,
} from '@kommex/contracts';
import Decimal from 'decimal.js';
import { and, desc, eq, getTableColumns, inArray, sql } from 'drizzle-orm';
import { AuditService } from '../audit/audit.module';
import { recordSalePayments } from '../cash/record-payments';
import { DomainError, domainProblem } from '../common/http';
import { toDecimal } from '../common/numeric';
import { CreditService } from '../credit/credit.module';
import { DatabaseService } from '../database/database.service';
import { assertStoreReady, StoreGate } from '../database/store-gate';
import {
  auditEvents,
  cashSessions,
  customers,
  fiscalDocuments,
  priceLists,
  pickingTaskItems,
  pickingTasks,
  products,
  receivables,
  salePayments,
  salesOrderItems,
  salesOrders,
  storeVouchers,
  warehouses,
} from '../database/schema';
import { AuthenticatedUser } from '../identity/identity.module';
import { assertPermission } from '../identity/permissions';
import { salesNumber } from '../sync/cloud/rules';
import { buildPickingLines } from '../wms/picking-route';
import {
  applyOnHandDelta,
  AppTransaction,
  consumeReservation,
  lockActiveWarehouse,
  recordMovement,
  releaseReservation,
  reserveStock,
} from '../inventory/inventory.ledger';
import { createReceivables } from '../finance/record-titles';
import { buildSalesDraft } from './build-sales-draft';

@Injectable()
export class SalesService {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
    private readonly credit: CreditService,
    private readonly gate: StoreGate,
  ) {}

  async list(organizationId: string) {
    const orders = await this.database.db
      .select()
      .from(salesOrders)
      .where(eq(salesOrders.organizationId, organizationId))
      .orderBy(desc(salesOrders.createdAt));
    if (!orders.length) return [];
    const customerIds = [
      ...new Set(orders.map((order) => order.customerId).filter((id): id is string => Boolean(id))),
    ];
    const customerRows = customerIds.length
      ? await this.database.db
          .select({
            id: customers.id,
            state: customers.state,
            taxPayerType: customers.taxPayerType,
          })
          .from(customers)
          .where(
            and(eq(customers.organizationId, organizationId), inArray(customers.id, customerIds)),
          )
      : [];
    const customersById = new Map(customerRows.map((customer) => [customer.id, customer]));
    const warehouseIds = [...new Set(orders.map((order) => order.warehouseId))];
    const warehouseRows = await this.database.db
      .select({ id: warehouses.id, state: warehouses.state })
      .from(warehouses)
      .where(and(eq(warehouses.organizationId, organizationId), inArray(warehouses.id, warehouseIds)));
    const warehousesById = new Map(warehouseRows.map((warehouse) => [warehouse.id, warehouse]));
    const items = await this.database.db
      .select({
        ...getTableColumns(salesOrderItems),
        productName: products.name,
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
          inArray(
            salesOrderItems.salesOrderId,
            orders.map((order) => order.id),
          ),
        ),
      );
    return orders.map(({ organizationId: _organizationId, replicaSyncedAt, ...order }) => ({
      ...order,
      replicaSyncedAt: replicaSyncedAt?.toISOString() ?? null,
      total: Number(order.total),
      confirmedAt: order.confirmedAt?.toISOString() ?? null,
      canceledAt: order.canceledAt?.toISOString() ?? null,
      createdAt: order.createdAt.toISOString(),
      updatedAt: order.updatedAt.toISOString(),
      freightAmount: Number(order.freightAmount),
      changeAmount: Number(order.changeAmount),
      customerState: order.customerId ? (customersById.get(order.customerId)?.state ?? null) : null,
      customerTaxPayerType: order.customerId
        ? (customersById.get(order.customerId)?.taxPayerType ?? null)
        : null,
      issuerState: warehousesById.get(order.warehouseId)?.state ?? null,
      items: items
        .filter((item) => item.salesOrderId === order.id)
        .map(({ organizationId: _itemOrganizationId, ...item }) => ({
          ...item,
          quantity: Number(item.quantity),
          unitPrice: Number(item.unitPrice),
          listUnitPrice: Number(item.listUnitPrice),
          discountAmount: Number(item.discountAmount),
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
          listUnitPrice: salesOrderItems.listUnitPrice,
          discountAmount: salesOrderItems.discountAmount,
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
            columns: { name: true, taxPayerType: true, state: true },
            where: and(
              eq(customers.organizationId, organizationId),
              eq(customers.id, order.customerId),
            ),
          })
        : Promise.resolve(undefined),
      this.database.db.query.warehouses.findFirst({
        columns: { name: true, state: true },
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

    const { organizationId: _organizationId, replicaSyncedAt, ...serializedOrder } = order;
    return {
      ...serializedOrder,
      replicaSyncedAt: replicaSyncedAt?.toISOString() ?? null,
      customerName: customer?.name ?? null,
      customerTaxPayerType: customer?.taxPayerType ?? null,
      customerState: customer?.state ?? null,
      issuerState: warehouse?.state ?? null,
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
        listUnitPrice: Number(item.listUnitPrice),
        discountAmount: Number(item.discountAmount),
        lineTotal: Number(item.lineTotal),
        createdAt: item.createdAt.toISOString(),
      })),
    };
  }

  async create(principal: AuthenticatedUser, input: CreateSalesOrderRequest) {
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
      const { lines, authorizedDiscounts, snapshotPriceListId, freight, total } =
        await buildSalesDraft(tx, principal, input);

      const paymentMode = input.paymentMode ?? (input.customerId ? 'CREDIT' : 'CASH');
      const channel = input.channel ?? 'ORDER';
      if (paymentMode === 'CREDIT' && !input.customerId) {
        throw domainProblem(
          'CUSTOMER_REQUIRED',
          'Credit sales require a customer',
          HttpStatus.CONFLICT,
        );
      }
      if (input.customerId && paymentMode === 'CREDIT') {
        await this.credit.assertOrderAllowed(tx, principal.organizationId, input.customerId, total);
      } else if (input.customerId) {
        await this.credit.assertCustomerActive(tx, principal.organizationId, input.customerId);
      }

      const warehouse = await tx.query.warehouses.findFirst({
        columns: { branchId: true },
        where: and(
          eq(warehouses.organizationId, principal.organizationId),
          eq(warehouses.id, input.warehouseId),
        ),
      });
      const number = await nextSalesNumber(tx, principal.organizationId);
      const order = (
        await tx
          .insert(salesOrders)
          .values({
            organizationId: principal.organizationId,
            number,
            warehouseId: input.warehouseId,
            branchId: warehouse?.branchId,
            customerId: input.customerId,
            sellerUserId: input.sellerUserId ?? principal.userId,
            priceListId: snapshotPriceListId,
            channel,
            paymentMode,
            notes: input.notes,
            carrierName: input.carrierName,
            freightAmount: freight.toFixed(4),
            installmentCount: input.installmentCount ?? 1,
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
            listUnitPrice: line.listUnitPrice,
            discountAmount: line.discountAmount,
            packageId: line.packageId,
            packageQuantity: line.packageQuantity,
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

  async update(
    principal: AuthenticatedUser,
    orderId: string,
    input: UpdateSalesOrderRequest,
  ) {
    return this.database.db.transaction(async (tx) => {
      await tx.execute(sql`
        select id from sales_orders
        where organization_id = ${principal.organizationId} and id = ${orderId}
        for update
      `);
      const order = await tx.query.salesOrders.findFirst({
        where: and(
          eq(salesOrders.organizationId, principal.organizationId),
          eq(salesOrders.id, orderId),
        ),
      });
      if (!order) throw new DomainError('Sales order not found', HttpStatus.NOT_FOUND);
      if (order.status !== 'DRAFT') {
        throw domainProblem(
          'INVALID_SALES_ORDER_TRANSITION',
          'Only draft sales orders can be edited',
          HttpStatus.CONFLICT,
        );
      }

      const warehouseIds = [...new Set([order.warehouseId, input.warehouseId])].sort();
      for (const warehouseId of warehouseIds) {
        await lockActiveWarehouse(tx, principal.organizationId, warehouseId);
      }
      const oldItems = await tx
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
            eq(salesOrderItems.salesOrderId, orderId),
          ),
        )
        .orderBy(salesOrderItems.productId);
      if (order.reserved) {
        for (const item of oldItems) {
          if (!item.trackStock) continue;
          await releaseReservation(tx, {
            organizationId: principal.organizationId,
            warehouseId: order.warehouseId,
            productId: item.productId,
            quantity: item.quantity,
          });
        }
      }

      const { lines, authorizedDiscounts, snapshotPriceListId, freight, total } =
        await buildSalesDraft(tx, principal, input);
      const paymentMode = input.paymentMode ?? (input.customerId ? 'CREDIT' : 'CASH');
      if (paymentMode === 'CREDIT' && !input.customerId) {
        throw domainProblem(
          'CUSTOMER_REQUIRED',
          'Credit sales require a customer',
          HttpStatus.CONFLICT,
        );
      }
      if (input.customerId && paymentMode === 'CREDIT') {
        await this.credit.assertOrderAllowed(tx, principal.organizationId, input.customerId, total);
      } else if (input.customerId) {
        await this.credit.assertCustomerActive(tx, principal.organizationId, input.customerId);
      }
      const warehouse = await tx.query.warehouses.findFirst({
        columns: { branchId: true },
        where: and(
          eq(warehouses.organizationId, principal.organizationId),
          eq(warehouses.id, input.warehouseId),
        ),
      });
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

      await tx
        .delete(salesOrderItems)
        .where(
          and(
            eq(salesOrderItems.organizationId, principal.organizationId),
            eq(salesOrderItems.salesOrderId, orderId),
          ),
        );
      const insertedItems = await tx
        .insert(salesOrderItems)
        .values(
          lines.map((line) => ({
            organizationId: principal.organizationId,
            salesOrderId: orderId,
            productId: line.productId,
            quantity: line.quantity,
            unitPrice: line.unitPrice,
            listUnitPrice: line.listUnitPrice,
            discountAmount: line.discountAmount,
            packageId: line.packageId,
            packageQuantity: line.packageQuantity,
            lineTotal: line.lineTotal,
          })),
        )
        .returning();
      const [updated] = await tx
        .update(salesOrders)
        .set({
          warehouseId: input.warehouseId,
          branchId: warehouse?.branchId,
          customerId: input.customerId ?? null,
          sellerUserId: input.sellerUserId ?? order.sellerUserId,
          priceListId: snapshotPriceListId,
          channel: input.channel ?? order.channel,
          paymentMode,
          notes: input.notes ?? null,
          carrierName: input.carrierName ?? null,
          freightAmount: freight.toFixed(4),
          installmentCount: input.installmentCount ?? 1,
          total: total.toFixed(4),
          reserved: tracked.length > 0,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(salesOrders.organizationId, principal.organizationId),
            eq(salesOrders.id, orderId),
          ),
        )
        .returning();
      await tx.insert(auditEvents).values(
        this.audit.event({
          organizationId: principal.organizationId,
          actorUserId: principal.userId,
          action: 'sales_order.updated',
          entityType: 'sales_order',
          entityId: orderId,
        }),
      );
      if (authorizedDiscounts.length) {
        await tx.insert(auditEvents).values(
          this.audit.event({
            organizationId: principal.organizationId,
            actorUserId: principal.userId,
            action: 'sales_order.discount_authorized',
            entityType: 'sales_order',
            entityId: orderId,
            payload: { lines: authorizedDiscounts },
          }),
        );
      }
      return {
        ...updated!,
        total: Number(updated!.total),
        items: insertedItems.map((item) => ({
          ...item,
          quantity: Number(item.quantity),
          unitPrice: Number(item.unitPrice),
          lineTotal: Number(item.lineTotal),
        })),
      };
    });
  }

  async confirm(
    principal: AuthenticatedUser,
    orderId: string,
    input: ConfirmSalesOrderRequest = {},
    options?: { collectedExternally?: boolean },
  ) {
    assertStoreReady(this.gate);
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
      if (
        order.status === 'CONFIRMED' ||
        order.status === 'RESERVED' ||
        order.status === 'PICKING' ||
        order.status === 'SHIPPED'
      ) {
        return { ...order, total: Number(order.total), idempotent: true };
      }
      if (order.status !== 'DRAFT') {
        throw new DomainError(
          'Only draft sales orders can be confirmed',
          HttpStatus.CONFLICT,
          'https://kommex.local/problems/invalid-sales-order-transition',
        );
      }

      if (order.customerId && order.paymentMode === 'CREDIT') {
        await this.credit.assertOrderAllowed(
          tx,
          principal.organizationId,
          order.customerId,
          order.total,
        );
      } else if (order.customerId) {
        await this.credit.assertCustomerActive(tx, principal.organizationId, order.customerId);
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
        const counter = order.channel === 'COUNTER';
        if (order.reserved && !counter) continue;
        if (order.reserved && counter) {
          await consumeReservation(tx, {
            organizationId: principal.organizationId,
            warehouseId: order.warehouseId,
            productId: item.productId,
            quantity: item.quantity,
          });
        } else {
          await applyOnHandDelta(tx, {
            organizationId: principal.organizationId,
            warehouseId: order.warehouseId,
            productId: item.productId,
            delta: new Decimal(item.quantity).negated(),
          });
        }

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

      await tx.execute(sql`
        INSERT INTO sales_order_settlements (organization_id, sales_order_id)
        VALUES (${principal.organizationId}, ${order.id})
      `);
      const settlement = await recordSalePayments(
        tx,
        principal,
        {
          id: order.id,
          warehouseId: order.warehouseId,
          channel: order.channel,
          paymentMode: order.paymentMode,
          total: order.total,
        },
        { ...input, collectedExternally: options?.collectedExternally },
      );
      if (settlement.financed.greaterThan(0) && order.customerId) {
        await createReceivables(tx, {
          organizationId: principal.organizationId,
          customerId: order.customerId,
          salesOrderId: order.id,
          amount: settlement.financed,
          installmentCount: order.installmentCount,
        });
      }

      const confirmed = (
        await tx
          .update(salesOrders)
          .set({
            status: 'CONFIRMED',
            cashSessionId: settlement.sessionId,
            changeAmount: settlement.change.toFixed(4),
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
          payload: { cashSessionId: settlement.sessionId },
        }),
      );

      if (confirmed.reserved && order.channel !== 'COUNTER') {
        await this.createPickingTaskForOrder(tx, principal, confirmed);
        return { ...confirmed, status: 'PICKING' as const, total: Number(confirmed.total), idempotent: false };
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

    const lines = await buildPickingLines(
      tx,
      principal.organizationId,
      order.warehouseId,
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
      const counterVoid = order.channel === 'COUNTER' && order.status === 'CONFIRMED';
      if (order.status !== 'DRAFT' && !counterVoid) {
        throw new DomainError(
          'Only draft sales orders can be canceled',
          HttpStatus.CONFLICT,
          'https://kommex.local/problems/invalid-sales-order-transition',
        );
      }
      assertPermission(principal, 'sales.cancel');

      if (counterVoid) {
        await this.voidConfirmedCounter(tx, principal, order);
      } else if (order.reserved) {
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
            changeAmount: '0.0000',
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

  private async voidConfirmedCounter(
    tx: AppTransaction,
    principal: AuthenticatedUser,
    order: typeof salesOrders.$inferSelect,
  ) {
    if (order.fiscalStatus === 'AUTHORIZED' || order.fiscalStatus === 'PARTIAL') {
      throw domainProblem(
        'FISCAL_ALREADY_AUTHORIZED',
        'Authorized fiscal documents must be canceled before the sale',
        HttpStatus.CONFLICT,
      );
    }
    const authorized = await tx
      .select({ id: fiscalDocuments.id })
      .from(fiscalDocuments)
      .where(
        and(
          eq(fiscalDocuments.organizationId, principal.organizationId),
          eq(fiscalDocuments.salesOrderId, order.id),
          eq(fiscalDocuments.status, 'AUTHORIZED'),
        ),
      )
      .limit(1);
    if (authorized.length > 0) {
      throw domainProblem(
        'FISCAL_ALREADY_AUTHORIZED',
        'Authorized fiscal documents must be canceled before the sale',
        HttpStatus.CONFLICT,
      );
    }

    const payments = await tx
      .select()
      .from(salePayments)
      .where(
        and(
          eq(salePayments.organizationId, principal.organizationId),
          eq(salePayments.salesOrderId, order.id),
        ),
      );
    const sessionIds = [
      ...new Set(payments.map((payment) => payment.cashSessionId).filter((id): id is string => !!id)),
    ];
    for (const sessionId of sessionIds) {
      const [session] = await tx
        .select({ status: cashSessions.status })
        .from(cashSessions)
        .where(
          and(
            eq(cashSessions.organizationId, principal.organizationId),
            eq(cashSessions.id, sessionId),
          ),
        )
        .for('update');
      if (!session || session.status !== 'OPEN') {
        throw domainProblem(
          'CASH_SESSION_CLOSED',
          'Cash session is not open',
          HttpStatus.CONFLICT,
        );
      }
    }

    for (const payment of payments) {
      if (payment.method !== 'STORE_CREDIT' || !payment.voucherId) continue;
      const [voucher] = await tx
        .select()
        .from(storeVouchers)
        .where(
          and(
            eq(storeVouchers.organizationId, principal.organizationId),
            eq(storeVouchers.id, payment.voucherId),
          ),
        )
        .for('update');
      if (!voucher) continue;
      const balance = toDecimal(voucher.balance).plus(toDecimal(payment.amount));
      await tx
        .update(storeVouchers)
        .set({
          balance: balance.toFixed(4),
          status: 'OPEN',
          updatedAt: new Date(),
        })
        .where(eq(storeVouchers.id, voucher.id));
    }

    if (payments.length > 0) {
      await tx
        .delete(salePayments)
        .where(
          and(
            eq(salePayments.organizationId, principal.organizationId),
            eq(salePayments.salesOrderId, order.id),
          ),
        );
    }

    const titles = await tx
      .select()
      .from(receivables)
      .where(
        and(
          eq(receivables.organizationId, principal.organizationId),
          eq(receivables.salesOrderId, order.id),
        ),
      );
    for (const title of titles) {
      if (toDecimal(title.balance).lessThan(toDecimal(title.amount))) {
        throw domainProblem(
          'TITLE_SETTLED',
          'Settled receivables must be reversed before canceling the sale',
          HttpStatus.CONFLICT,
        );
      }
    }
    if (titles.length > 0) {
      await tx
        .update(receivables)
        .set({ status: 'CANCELED', balance: '0.0000', updatedAt: new Date() })
        .where(
          and(
            eq(receivables.organizationId, principal.organizationId),
            eq(receivables.salesOrderId, order.id),
          ),
        );
    }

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
      );
    for (const item of items) {
      if (!item.trackStock) continue;
      await applyOnHandDelta(tx, {
        organizationId: principal.organizationId,
        warehouseId: order.warehouseId,
        productId: item.productId,
        delta: item.quantity,
      });
      await recordMovement(tx, {
        organizationId: principal.organizationId,
        warehouseId: order.warehouseId,
        productId: item.productId,
        type: 'RETURN_SALE',
        quantity: item.quantity,
        idempotencyKey: `sales-void:${order.id}:${item.productId}`,
        reason: `Sales order ${order.number} canceled`,
        referenceId: order.id,
        createdBy: principal.userId,
      });
    }
  }
}

async function nextSalesNumber(tx: AppTransaction, organizationId: string): Promise<string> {
  const rows = await tx.execute<{ last_number: number; device_id: string }>(sql`
    INSERT INTO sales_order_sequences (organization_id, device_id, last_number)
    SELECT ${organizationId},
      COALESCE(NULLIF(current_setting('kommex.device_id', true), ''), '00000000-0000-0000-0000-000000000000')::uuid,
      1
    ON CONFLICT (organization_id, device_id)
    DO UPDATE SET last_number = sales_order_sequences.last_number + 1
    RETURNING last_number, device_id
  `);
  const last = rows.rows[0]?.last_number;
  const device = rows.rows[0]?.device_id ?? '';
  if (!last) throw new DomainError('Could not allocate order number');
  return salesNumber(device, last);
}
