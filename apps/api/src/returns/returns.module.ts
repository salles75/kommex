import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Injectable,
  Module,
  Param,
  Post,
} from '@nestjs/common';
import {
  CreatePurchaseReturnRequest,
  createPurchaseReturnRequestSchema,
  CreateSalesReturnRequest,
  createSalesReturnRequestSchema,
  uuidSchema,
} from '@kommex/contracts';
import Decimal from 'decimal.js';
import { and, desc, eq, getTableColumns, inArray, ne, sql } from 'drizzle-orm';
import { AuditModule, AuditService } from '../audit/audit.module';
import { DomainError, ZodValidationPipe } from '../common/http';
import { DatabaseService } from '../database/database.service';
import {
  auditEvents,
  products,
  purchaseOrderItems,
  purchaseOrders,
  purchaseReturnItems,
  purchaseReturns,
  salesOrderItems,
  salesOrders,
  salesReturnItems,
  salesReturns,
  storeVouchers,
  warehouses,
} from '../database/schema';
import { AuthenticatedUser } from '../identity/identity.module';
import { assertPermission } from '../identity/permissions';
import {
  applyOnHandDelta,
  lockActiveWarehouse,
  recordMovement,
  releaseReservation,
  type AppTransaction,
} from '../inventory/inventory.ledger';
import { CurrentTenant } from '../tenants/tenants.module';

const INVALID_RETURN = 'https://kommex.local/problems/invalid-return-transition';

function assertCanCloseReturn(principal: AuthenticatedUser): void {
  assertPermission(principal, 'returns.close');
}

@Injectable()
export class ReturnsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  listSales(organizationId: string) {
    return this.loadSales(organizationId);
  }

  async detailSales(organizationId: string, returnId: string) {
    const row = (await this.loadSales(organizationId, returnId))[0];
    if (!row) throw new DomainError('Sales return not found', HttpStatus.NOT_FOUND);
    return row;
  }

  listPurchases(organizationId: string) {
    return this.loadPurchases(organizationId);
  }

  async detailPurchase(organizationId: string, returnId: string) {
    const row = (await this.loadPurchases(organizationId, returnId))[0];
    if (!row) throw new DomainError('Purchase return not found', HttpStatus.NOT_FOUND);
    return row;
  }

  async createSales(principal: AuthenticatedUser, input: CreateSalesReturnRequest) {
    const result = await this.database.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(
        hashtext(${principal.organizationId}), hashtext(${input.idempotencyKey})
      )`);
      const existing = await tx.query.salesReturns.findFirst({
        columns: { id: true },
        where: and(
          eq(salesReturns.organizationId, principal.organizationId),
          eq(salesReturns.idempotencyKey, input.idempotencyKey),
        ),
      });
      if (existing) return { id: existing.id, idempotent: true };

      const order = await tx.query.salesOrders.findFirst({
        where: and(
          eq(salesOrders.organizationId, principal.organizationId),
          eq(salesOrders.id, input.salesOrderId),
        ),
      });
      if (!order) throw new DomainError('Sales order not found', HttpStatus.NOT_FOUND);
      if (
        order.status !== 'CONFIRMED' &&
        order.status !== 'RESERVED' &&
        order.status !== 'PICKING' &&
        order.status !== 'SHIPPED'
      ) {
        throw new DomainError('Only confirmed sales orders can be returned', HttpStatus.CONFLICT);
      }

      const originalItems = await tx
        .select()
        .from(salesOrderItems)
        .where(
          and(
            eq(salesOrderItems.organizationId, principal.organizationId),
            eq(salesOrderItems.salesOrderId, order.id),
          ),
        );
      const originalByProduct = new Map(originalItems.map((item) => [item.productId, item]));
      const lines = [];
      for (const item of input.items) {
        const original = originalByProduct.get(item.productId);
        if (!original) {
          throw new DomainError(
            `Product ${item.productId} is not part of the sales order`,
            HttpStatus.NOT_FOUND,
          );
        }
        const already = await this.salesReturnedQuantity(
          tx,
          principal.organizationId,
          order.id,
          item.productId,
        );
        const remaining = new Decimal(original.quantity).minus(already);
        if (remaining.lessThan(item.quantity)) {
          throw new DomainError(
            `Return quantity exceeds remaining quantity for product ${item.productId}`,
            HttpStatus.CONFLICT,
          );
        }
        const unitPrice = new Decimal(original.unitPrice);
        lines.push({
          productId: item.productId,
          quantity: new Decimal(item.quantity).toFixed(4),
          unitPrice: unitPrice.toFixed(4),
          lineTotal: unitPrice.mul(item.quantity).toFixed(4),
        });
      }
      const total = lines.reduce((sum, line) => sum.plus(line.lineTotal), new Decimal(0));
      const created = (
        await tx
          .insert(salesReturns)
          .values({
            organizationId: principal.organizationId,
            salesOrderId: order.id,
            warehouseId: order.warehouseId,
            idempotencyKey: input.idempotencyKey,
            notes: input.notes,
            total: total.toFixed(4),
            createdBy: principal.userId,
          })
          .returning()
      )[0]!;
      await tx.insert(salesReturnItems).values(
        lines.map((line) => ({
          organizationId: principal.organizationId,
          salesReturnId: created.id,
          ...line,
        })),
      );
      await tx.insert(auditEvents).values(
        this.audit.event({
          organizationId: principal.organizationId,
          actorUserId: principal.userId,
          action: 'sales_return.created',
          entityType: 'sales_return',
          entityId: created.id,
        }),
      );
      return { id: created.id, idempotent: false };
    });
    return {
      ...(await this.detailSales(principal.organizationId, result.id)),
      idempotent: result.idempotent,
    };
  }

  async confirmSales(principal: AuthenticatedUser, returnId: string) {
    assertCanCloseReturn(principal);
    const idempotent = await this.database.db.transaction(async (tx) => {
      await this.lockSalesReturn(tx, principal.organizationId, returnId);
      const doc = await tx.query.salesReturns.findFirst({
        where: and(
          eq(salesReturns.organizationId, principal.organizationId),
          eq(salesReturns.id, returnId),
        ),
      });
      if (!doc) throw new DomainError('Sales return not found', HttpStatus.NOT_FOUND);
      if (doc.status === 'CONFIRMED') return true;
      if (doc.status !== 'DRAFT') {
        throw new DomainError(
          'Only draft returns can be confirmed',
          HttpStatus.CONFLICT,
          INVALID_RETURN,
        );
      }

      await lockActiveWarehouse(tx, principal.organizationId, doc.warehouseId);
      const items = await tx
        .select()
        .from(salesReturnItems)
        .where(
          and(
            eq(salesReturnItems.organizationId, principal.organizationId),
            eq(salesReturnItems.salesReturnId, returnId),
          ),
        )
        .orderBy(salesReturnItems.productId);

      const originalItems = await tx
        .select()
        .from(salesOrderItems)
        .where(
          and(
            eq(salesOrderItems.organizationId, principal.organizationId),
            eq(salesOrderItems.salesOrderId, doc.salesOrderId),
          ),
        );
      const originalByProduct = new Map(originalItems.map((item) => [item.productId, item]));
      const order = await tx.query.salesOrders.findFirst({
        columns: { status: true, reserved: true, channel: true },
        where: and(
          eq(salesOrders.organizationId, principal.organizationId),
          eq(salesOrders.id, doc.salesOrderId),
        ),
      });
      const stillReserved =
        order?.reserved === true && order.status !== 'SHIPPED' && order.channel !== 'COUNTER';
      for (const item of items) {
        const original = originalByProduct.get(item.productId);
        if (!original) {
          throw new DomainError('Return item is not part of the sales order', HttpStatus.CONFLICT);
        }
        const already = await this.salesReturnedQuantity(
          tx,
          principal.organizationId,
          doc.salesOrderId,
          item.productId,
          returnId,
        );
        if (new Decimal(original.quantity).minus(already).lessThan(item.quantity)) {
          throw new DomainError(
            `Return quantity exceeds remaining quantity for product ${item.productId}`,
            HttpStatus.CONFLICT,
          );
        }
        if (stillReserved) {
          await releaseReservation(tx, {
            organizationId: principal.organizationId,
            warehouseId: doc.warehouseId,
            productId: item.productId,
            quantity: item.quantity,
          });
        } else {
          await applyOnHandDelta(tx, {
            organizationId: principal.organizationId,
            warehouseId: doc.warehouseId,
            productId: item.productId,
            delta: item.quantity,
          });
          await recordMovement(tx, {
            organizationId: principal.organizationId,
            warehouseId: doc.warehouseId,
            productId: item.productId,
            type: 'RETURN_SALE',
            quantity: item.quantity,
            idempotencyKey: `sales-return:${doc.id}:${item.productId}`,
            reason: `Sales return ${doc.number} confirmed`,
            referenceId: doc.id,
            createdBy: principal.userId,
          });
        }
      }

      await tx
        .update(salesReturns)
        .set({
          status: 'CONFIRMED',
          confirmedBy: principal.userId,
          confirmedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(salesReturns.organizationId, principal.organizationId),
            eq(salesReturns.id, returnId),
          ),
        );
      await tx.insert(auditEvents).values(
        this.audit.event({
          organizationId: principal.organizationId,
          actorUserId: principal.userId,
          action: 'sales_return.confirmed',
          entityType: 'sales_return',
          entityId: returnId,
        }),
      );
      if (Number(doc.total) > 0) {
        const existingVoucher = await tx.query.storeVouchers.findFirst({
          where: and(
            eq(storeVouchers.organizationId, principal.organizationId),
            eq(storeVouchers.salesReturnId, doc.id),
          ),
        });
        if (!existingVoucher) {
          const sale = await tx.query.salesOrders.findFirst({
            columns: { customerId: true },
            where: and(
              eq(salesOrders.organizationId, principal.organizationId),
              eq(salesOrders.id, doc.salesOrderId),
            ),
          });
          await tx.insert(storeVouchers).values({
            organizationId: principal.organizationId,
            code: `VL-${doc.number}`,
            customerId: sale?.customerId,
            salesReturnId: doc.id,
            amount: doc.total,
            balance: doc.total,
            createdBy: principal.userId,
          });
        }
      }
      return false;
    });
    return { ...(await this.detailSales(principal.organizationId, returnId)), idempotent };
  }

  async cancelSales(principal: AuthenticatedUser, returnId: string) {
    assertCanCloseReturn(principal);
    const idempotent = await this.database.db.transaction(async (tx) => {
      await this.lockSalesReturn(tx, principal.organizationId, returnId);
      const doc = await tx.query.salesReturns.findFirst({
        where: and(
          eq(salesReturns.organizationId, principal.organizationId),
          eq(salesReturns.id, returnId),
        ),
      });
      if (!doc) throw new DomainError('Sales return not found', HttpStatus.NOT_FOUND);
      if (doc.status === 'CANCELED') return true;
      if (doc.status !== 'DRAFT') {
        throw new DomainError(
          'Only draft returns can be canceled',
          HttpStatus.CONFLICT,
          INVALID_RETURN,
        );
      }
      await tx
        .update(salesReturns)
        .set({
          status: 'CANCELED',
          canceledBy: principal.userId,
          canceledAt: new Date(),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(salesReturns.organizationId, principal.organizationId),
            eq(salesReturns.id, returnId),
          ),
        );
      await tx.insert(auditEvents).values(
        this.audit.event({
          organizationId: principal.organizationId,
          actorUserId: principal.userId,
          action: 'sales_return.canceled',
          entityType: 'sales_return',
          entityId: returnId,
        }),
      );
      return false;
    });
    return { ...(await this.detailSales(principal.organizationId, returnId)), idempotent };
  }

  async createPurchase(principal: AuthenticatedUser, input: CreatePurchaseReturnRequest) {
    const result = await this.database.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(
        hashtext(${principal.organizationId}), hashtext(${input.idempotencyKey})
      )`);
      const existing = await tx.query.purchaseReturns.findFirst({
        columns: { id: true },
        where: and(
          eq(purchaseReturns.organizationId, principal.organizationId),
          eq(purchaseReturns.idempotencyKey, input.idempotencyKey),
        ),
      });
      if (existing) return { id: existing.id, idempotent: true };

      const order = await tx.query.purchaseOrders.findFirst({
        where: and(
          eq(purchaseOrders.organizationId, principal.organizationId),
          eq(purchaseOrders.id, input.purchaseOrderId),
        ),
      });
      if (!order) throw new DomainError('Purchase order not found', HttpStatus.NOT_FOUND);
      if (order.status !== 'RECEIVED') {
        throw new DomainError('Only received purchase orders can be returned', HttpStatus.CONFLICT);
      }

      const originalItems = await tx
        .select()
        .from(purchaseOrderItems)
        .where(
          and(
            eq(purchaseOrderItems.organizationId, principal.organizationId),
            eq(purchaseOrderItems.purchaseOrderId, order.id),
          ),
        );
      const originalByProduct = new Map(originalItems.map((item) => [item.productId, item]));
      const lines = [];
      for (const item of input.items) {
        const original = originalByProduct.get(item.productId);
        if (!original) {
          throw new DomainError(
            `Product ${item.productId} is not part of the purchase order`,
            HttpStatus.NOT_FOUND,
          );
        }
        const already = await this.purchaseReturnedQuantity(
          tx,
          principal.organizationId,
          order.id,
          item.productId,
        );
        if (new Decimal(original.quantity).minus(already).lessThan(item.quantity)) {
          throw new DomainError(
            `Return quantity exceeds remaining quantity for product ${item.productId}`,
            HttpStatus.CONFLICT,
          );
        }
        const unitCost = new Decimal(original.unitCost);
        lines.push({
          productId: item.productId,
          quantity: new Decimal(item.quantity).toFixed(4),
          unitCost: unitCost.toFixed(4),
          lineTotal: unitCost.mul(item.quantity).toFixed(4),
        });
      }
      const total = lines.reduce((sum, line) => sum.plus(line.lineTotal), new Decimal(0));
      const created = (
        await tx
          .insert(purchaseReturns)
          .values({
            organizationId: principal.organizationId,
            purchaseOrderId: order.id,
            warehouseId: order.warehouseId,
            idempotencyKey: input.idempotencyKey,
            notes: input.notes,
            total: total.toFixed(4),
            createdBy: principal.userId,
          })
          .returning()
      )[0]!;
      await tx.insert(purchaseReturnItems).values(
        lines.map((line) => ({
          organizationId: principal.organizationId,
          purchaseReturnId: created.id,
          ...line,
        })),
      );
      await tx.insert(auditEvents).values(
        this.audit.event({
          organizationId: principal.organizationId,
          actorUserId: principal.userId,
          action: 'purchase_return.created',
          entityType: 'purchase_return',
          entityId: created.id,
        }),
      );
      return { id: created.id, idempotent: false };
    });
    return {
      ...(await this.detailPurchase(principal.organizationId, result.id)),
      idempotent: result.idempotent,
    };
  }

  async confirmPurchase(principal: AuthenticatedUser, returnId: string) {
    assertCanCloseReturn(principal);
    const idempotent = await this.database.db.transaction(async (tx) => {
      await this.lockPurchaseReturn(tx, principal.organizationId, returnId);
      const doc = await tx.query.purchaseReturns.findFirst({
        where: and(
          eq(purchaseReturns.organizationId, principal.organizationId),
          eq(purchaseReturns.id, returnId),
        ),
      });
      if (!doc) throw new DomainError('Purchase return not found', HttpStatus.NOT_FOUND);
      if (doc.status === 'CONFIRMED') return true;
      if (doc.status !== 'DRAFT') {
        throw new DomainError(
          'Only draft returns can be confirmed',
          HttpStatus.CONFLICT,
          INVALID_RETURN,
        );
      }

      await lockActiveWarehouse(tx, principal.organizationId, doc.warehouseId);
      const items = await tx
        .select()
        .from(purchaseReturnItems)
        .where(
          and(
            eq(purchaseReturnItems.organizationId, principal.organizationId),
            eq(purchaseReturnItems.purchaseReturnId, returnId),
          ),
        )
        .orderBy(purchaseReturnItems.productId);

      const originalItems = await tx
        .select()
        .from(purchaseOrderItems)
        .where(
          and(
            eq(purchaseOrderItems.organizationId, principal.organizationId),
            eq(purchaseOrderItems.purchaseOrderId, doc.purchaseOrderId),
          ),
        );
      const originalByProduct = new Map(originalItems.map((item) => [item.productId, item]));
      for (const item of items) {
        const original = originalByProduct.get(item.productId);
        if (!original) {
          throw new DomainError(
            'Return item is not part of the purchase order',
            HttpStatus.CONFLICT,
          );
        }
        const already = await this.purchaseReturnedQuantity(
          tx,
          principal.organizationId,
          doc.purchaseOrderId,
          item.productId,
          returnId,
        );
        if (new Decimal(original.quantity).minus(already).lessThan(item.quantity)) {
          throw new DomainError(
            `Return quantity exceeds remaining quantity for product ${item.productId}`,
            HttpStatus.CONFLICT,
          );
        }
        await applyOnHandDelta(tx, {
          organizationId: principal.organizationId,
          warehouseId: doc.warehouseId,
          productId: item.productId,
          delta: new Decimal(item.quantity).negated(),
        });
        await recordMovement(tx, {
          organizationId: principal.organizationId,
          warehouseId: doc.warehouseId,
          productId: item.productId,
          type: 'RETURN_PURCHASE',
          quantity: new Decimal(item.quantity).negated(),
          idempotencyKey: `purchase-return:${doc.id}:${item.productId}`,
          reason: `Purchase return ${doc.number} confirmed`,
          referenceId: doc.id,
          createdBy: principal.userId,
        });
      }

      await tx
        .update(purchaseReturns)
        .set({
          status: 'CONFIRMED',
          confirmedBy: principal.userId,
          confirmedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(purchaseReturns.organizationId, principal.organizationId),
            eq(purchaseReturns.id, returnId),
          ),
        );
      await tx.insert(auditEvents).values(
        this.audit.event({
          organizationId: principal.organizationId,
          actorUserId: principal.userId,
          action: 'purchase_return.confirmed',
          entityType: 'purchase_return',
          entityId: returnId,
        }),
      );
      return false;
    });
    return { ...(await this.detailPurchase(principal.organizationId, returnId)), idempotent };
  }

  async cancelPurchase(principal: AuthenticatedUser, returnId: string) {
    assertCanCloseReturn(principal);
    const idempotent = await this.database.db.transaction(async (tx) => {
      await this.lockPurchaseReturn(tx, principal.organizationId, returnId);
      const doc = await tx.query.purchaseReturns.findFirst({
        where: and(
          eq(purchaseReturns.organizationId, principal.organizationId),
          eq(purchaseReturns.id, returnId),
        ),
      });
      if (!doc) throw new DomainError('Purchase return not found', HttpStatus.NOT_FOUND);
      if (doc.status === 'CANCELED') return true;
      if (doc.status !== 'DRAFT') {
        throw new DomainError(
          'Only draft returns can be canceled',
          HttpStatus.CONFLICT,
          INVALID_RETURN,
        );
      }
      await tx
        .update(purchaseReturns)
        .set({
          status: 'CANCELED',
          canceledBy: principal.userId,
          canceledAt: new Date(),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(purchaseReturns.organizationId, principal.organizationId),
            eq(purchaseReturns.id, returnId),
          ),
        );
      await tx.insert(auditEvents).values(
        this.audit.event({
          organizationId: principal.organizationId,
          actorUserId: principal.userId,
          action: 'purchase_return.canceled',
          entityType: 'purchase_return',
          entityId: returnId,
        }),
      );
      return false;
    });
    return { ...(await this.detailPurchase(principal.organizationId, returnId)), idempotent };
  }

  private async salesReturnedQuantity(
    tx: AppTransaction,
    organizationId: string,
    salesOrderId: string,
    productId: string,
    excludeReturnId?: string,
  ) {
    const [row] = await tx
      .select({
        quantity: sql<string>`coalesce(sum(${salesReturnItems.quantity}), 0)`,
      })
      .from(salesReturnItems)
      .innerJoin(
        salesReturns,
        and(
          eq(salesReturns.organizationId, salesReturnItems.organizationId),
          eq(salesReturns.id, salesReturnItems.salesReturnId),
        ),
      )
      .where(
        and(
          eq(salesReturnItems.organizationId, organizationId),
          eq(salesReturns.salesOrderId, salesOrderId),
          eq(salesReturnItems.productId, productId),
          inArray(salesReturns.status, ['DRAFT', 'CONFIRMED']),
          excludeReturnId ? ne(salesReturns.id, excludeReturnId) : sql`true`,
        ),
      );
    return new Decimal(row?.quantity ?? 0);
  }

  private async purchaseReturnedQuantity(
    tx: AppTransaction,
    organizationId: string,
    purchaseOrderId: string,
    productId: string,
    excludeReturnId?: string,
  ) {
    const [row] = await tx
      .select({
        quantity: sql<string>`coalesce(sum(${purchaseReturnItems.quantity}), 0)`,
      })
      .from(purchaseReturnItems)
      .innerJoin(
        purchaseReturns,
        and(
          eq(purchaseReturns.organizationId, purchaseReturnItems.organizationId),
          eq(purchaseReturns.id, purchaseReturnItems.purchaseReturnId),
        ),
      )
      .where(
        and(
          eq(purchaseReturnItems.organizationId, organizationId),
          eq(purchaseReturns.purchaseOrderId, purchaseOrderId),
          eq(purchaseReturnItems.productId, productId),
          inArray(purchaseReturns.status, ['DRAFT', 'CONFIRMED']),
          excludeReturnId ? ne(purchaseReturns.id, excludeReturnId) : sql`true`,
        ),
      );
    return new Decimal(row?.quantity ?? 0);
  }

  private async loadSales(organizationId: string, returnId?: string) {
    const docs = await this.database.db
      .select({
        ...getTableColumns(salesReturns),
        warehouseName: warehouses.name,
      })
      .from(salesReturns)
      .innerJoin(
        warehouses,
        and(
          eq(warehouses.organizationId, salesReturns.organizationId),
          eq(warehouses.id, salesReturns.warehouseId),
        ),
      )
      .where(
        returnId
          ? and(eq(salesReturns.organizationId, organizationId), eq(salesReturns.id, returnId))
          : eq(salesReturns.organizationId, organizationId),
      )
      .orderBy(desc(salesReturns.createdAt));
    if (!docs.length) return [];
    const items = await this.database.db
      .select({
        ...getTableColumns(salesReturnItems),
        productName: products.name,
        sku: products.sku,
      })
      .from(salesReturnItems)
      .innerJoin(
        products,
        and(
          eq(products.organizationId, salesReturnItems.organizationId),
          eq(products.id, salesReturnItems.productId),
        ),
      )
      .where(
        and(
          eq(salesReturnItems.organizationId, organizationId),
          inArray(
            salesReturnItems.salesReturnId,
            docs.map((doc) => doc.id),
          ),
        ),
      );
    return docs.map((doc) => {
      const { organizationId: _organizationId, ...row } = doc;
      return {
        ...row,
        total: Number(doc.total),
        createdAt: doc.createdAt.toISOString(),
        updatedAt: doc.updatedAt.toISOString(),
        confirmedAt: doc.confirmedAt?.toISOString() ?? null,
        canceledAt: doc.canceledAt?.toISOString() ?? null,
        items: items
          .filter((item) => item.salesReturnId === doc.id)
          .map(({ organizationId: _itemOrganizationId, salesReturnId, ...item }) => ({
            ...item,
            quantity: Number(item.quantity),
            unitPrice: Number(item.unitPrice),
            lineTotal: Number(item.lineTotal),
            createdAt: item.createdAt.toISOString(),
          })),
      };
    });
  }

  private async loadPurchases(organizationId: string, returnId?: string) {
    const docs = await this.database.db
      .select({
        ...getTableColumns(purchaseReturns),
        warehouseName: warehouses.name,
      })
      .from(purchaseReturns)
      .innerJoin(
        warehouses,
        and(
          eq(warehouses.organizationId, purchaseReturns.organizationId),
          eq(warehouses.id, purchaseReturns.warehouseId),
        ),
      )
      .where(
        returnId
          ? and(
              eq(purchaseReturns.organizationId, organizationId),
              eq(purchaseReturns.id, returnId),
            )
          : eq(purchaseReturns.organizationId, organizationId),
      )
      .orderBy(desc(purchaseReturns.createdAt));
    if (!docs.length) return [];
    const items = await this.database.db
      .select({
        ...getTableColumns(purchaseReturnItems),
        productName: products.name,
        sku: products.sku,
      })
      .from(purchaseReturnItems)
      .innerJoin(
        products,
        and(
          eq(products.organizationId, purchaseReturnItems.organizationId),
          eq(products.id, purchaseReturnItems.productId),
        ),
      )
      .where(
        and(
          eq(purchaseReturnItems.organizationId, organizationId),
          inArray(
            purchaseReturnItems.purchaseReturnId,
            docs.map((doc) => doc.id),
          ),
        ),
      );
    return docs.map((doc) => {
      const { organizationId: _organizationId, ...row } = doc;
      return {
        ...row,
        total: Number(doc.total),
        createdAt: doc.createdAt.toISOString(),
        updatedAt: doc.updatedAt.toISOString(),
        confirmedAt: doc.confirmedAt?.toISOString() ?? null,
        canceledAt: doc.canceledAt?.toISOString() ?? null,
        items: items
          .filter((item) => item.purchaseReturnId === doc.id)
          .map(({ organizationId: _itemOrganizationId, purchaseReturnId, ...item }) => ({
            ...item,
            quantity: Number(item.quantity),
            unitCost: Number(item.unitCost),
            lineTotal: Number(item.lineTotal),
            createdAt: item.createdAt.toISOString(),
          })),
      };
    });
  }

  private async lockSalesReturn(tx: AppTransaction, organizationId: string, returnId: string) {
    const locked = await tx.execute(sql`
      select id from sales_returns
      where organization_id = ${organizationId} and id = ${returnId}
      for update
    `);
    if (locked.rowCount !== 1) {
      throw new DomainError('Sales return not found', HttpStatus.NOT_FOUND);
    }
  }

  private async lockPurchaseReturn(tx: AppTransaction, organizationId: string, returnId: string) {
    const locked = await tx.execute(sql`
      select id from purchase_returns
      where organization_id = ${organizationId} and id = ${returnId}
      for update
    `);
    if (locked.rowCount !== 1) {
      throw new DomainError('Purchase return not found', HttpStatus.NOT_FOUND);
    }
  }
}

@Controller('sales/returns')
export class SalesReturnsController {
  constructor(private readonly returns: ReturnsService) {}

  @Get()
  list(@CurrentTenant() principal: AuthenticatedUser) {
    return this.returns.listSales(principal.organizationId);
  }

  @Get(':id')
  detail(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
  ) {
    return this.returns.detailSales(principal.organizationId, id);
  }

  @Post()
  create(
    @CurrentTenant() principal: AuthenticatedUser,
    @Body(new ZodValidationPipe(createSalesReturnRequestSchema)) input: CreateSalesReturnRequest,
  ) {
    return this.returns.createSales(principal, input);
  }

  @Post(':id/confirm')
  @HttpCode(HttpStatus.OK)
  confirm(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
  ) {
    return this.returns.confirmSales(principal, id);
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
  ) {
    return this.returns.cancelSales(principal, id);
  }
}

@Controller('purchases/returns')
export class PurchaseReturnsController {
  constructor(private readonly returns: ReturnsService) {}

  @Get()
  list(@CurrentTenant() principal: AuthenticatedUser) {
    return this.returns.listPurchases(principal.organizationId);
  }

  @Get(':id')
  detail(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
  ) {
    return this.returns.detailPurchase(principal.organizationId, id);
  }

  @Post()
  create(
    @CurrentTenant() principal: AuthenticatedUser,
    @Body(new ZodValidationPipe(createPurchaseReturnRequestSchema))
    input: CreatePurchaseReturnRequest,
  ) {
    return this.returns.createPurchase(principal, input);
  }

  @Post(':id/confirm')
  @HttpCode(HttpStatus.OK)
  confirm(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
  ) {
    return this.returns.confirmPurchase(principal, id);
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
  ) {
    return this.returns.cancelPurchase(principal, id);
  }
}

@Module({
  imports: [AuditModule],
  controllers: [SalesReturnsController, PurchaseReturnsController],
  providers: [ReturnsService],
})
export class ReturnsModule {}
