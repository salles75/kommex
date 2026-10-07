import { Body, Controller, Get, HttpCode, HttpStatus, Module, Param, Post } from '@nestjs/common';
import {
  CreateInventoryCountRequest,
  createInventoryCountRequestSchema,
  uuidSchema,
} from '@kommex/contracts';
import Decimal from 'decimal.js';
import { and, desc, eq, sql } from 'drizzle-orm';

import { AuditModule, AuditService } from '../audit/audit.module';
import { DomainError, ZodValidationPipe } from '../common/http';
import { toDecimal } from '../common/numeric';
import { DatabaseService } from '../database/database.service';
import {
  auditEvents,
  inventoryCountItems,
  inventoryCounts,
  products,
  stockBalances,
  warehouses,
} from '../database/schema';
import { assertPermission, type AuthenticatedUser } from '../identity/identity.module';
import { applyOnHandDelta, recordMovement } from './inventory.ledger';
import { CurrentTenant } from '../tenants/tenants.module';

@Controller('inventory/counts')
export class InventoryCountsController {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  list(@CurrentTenant() principal: AuthenticatedUser) {
    assertPermission(principal, 'inventory.count');
    return this.database.db
      .select({
        id: inventoryCounts.id,
        warehouseId: inventoryCounts.warehouseId,
        warehouseName: warehouses.name,
        status: inventoryCounts.status,
        itemCount: sql<number>`(
          select count(*)::int
          from inventory_count_items ici
          where ici.organization_id = ${inventoryCounts.organizationId}
            and ici.inventory_count_id = ${inventoryCounts.id}
        )`,
        createdAt: inventoryCounts.createdAt,
        updatedAt: inventoryCounts.updatedAt,
        postedAt: inventoryCounts.postedAt,
      })
      .from(inventoryCounts)
      .innerJoin(
        warehouses,
        and(
          eq(warehouses.organizationId, inventoryCounts.organizationId),
          eq(warehouses.id, inventoryCounts.warehouseId),
        ),
      )
      .where(eq(inventoryCounts.organizationId, principal.organizationId))
      .orderBy(desc(inventoryCounts.createdAt));
  }

  @Get(':id')
  async detail(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) countId: string,
  ) {
    assertPermission(principal, 'inventory.count');
    const [count] = await this.database.db
      .select({
        id: inventoryCounts.id,
        warehouseId: inventoryCounts.warehouseId,
        warehouseName: warehouses.name,
        status: inventoryCounts.status,
        createdAt: inventoryCounts.createdAt,
        updatedAt: inventoryCounts.updatedAt,
        postedAt: inventoryCounts.postedAt,
      })
      .from(inventoryCounts)
      .innerJoin(
        warehouses,
        and(
          eq(warehouses.organizationId, inventoryCounts.organizationId),
          eq(warehouses.id, inventoryCounts.warehouseId),
        ),
      )
      .where(
        and(
          eq(inventoryCounts.organizationId, principal.organizationId),
          eq(inventoryCounts.id, countId),
        ),
      )
      .limit(1);
    if (!count) throw new DomainError('Inventory count not found', HttpStatus.NOT_FOUND);
    const items = await this.database.db
      .select({
        id: inventoryCountItems.id,
        productId: inventoryCountItems.productId,
        productName: products.name,
        productSku: products.sku,
        countedQuantity: inventoryCountItems.countedQuantity,
        systemQuantity: inventoryCountItems.systemQuantity,
      })
      .from(inventoryCountItems)
      .innerJoin(
        products,
        and(
          eq(products.organizationId, inventoryCountItems.organizationId),
          eq(products.id, inventoryCountItems.productId),
        ),
      )
      .where(
        and(
          eq(inventoryCountItems.organizationId, principal.organizationId),
          eq(inventoryCountItems.inventoryCountId, countId),
        ),
      );
    return {
      ...count,
      itemCount: items.length,
      items: items.map((item) => ({
        ...item,
        countedQuantity: Number(item.countedQuantity),
        systemQuantity: item.systemQuantity === null ? null : Number(item.systemQuantity),
      })),
    };
  }

  @Post()
  create(
    @CurrentTenant() principal: AuthenticatedUser,
    @Body(new ZodValidationPipe(createInventoryCountRequestSchema))
    input: CreateInventoryCountRequest,
  ) {
    assertPermission(principal, 'inventory.count');
    return this.database.db.transaction(async (tx) => {
      const existing = await tx.query.inventoryCounts.findFirst({
        where: and(
          eq(inventoryCounts.organizationId, principal.organizationId),
          eq(inventoryCounts.idempotencyKey, input.idempotencyKey),
        ),
      });
      if (existing) return { ...existing, idempotent: true };
      const [count] = await tx
        .insert(inventoryCounts)
        .values({
          organizationId: principal.organizationId,
          warehouseId: input.warehouseId,
          idempotencyKey: input.idempotencyKey,
          createdBy: principal.userId,
        })
        .returning();
      await tx.insert(inventoryCountItems).values(
        input.items.map((item) => ({
          organizationId: principal.organizationId,
          inventoryCountId: count!.id,
          productId: item.productId,
          countedQuantity: new Decimal(item.countedQuantity).toFixed(4),
        })),
      );
      return { ...count!, idempotent: false };
    });
  }

  @Post(':id/post')
  @HttpCode(HttpStatus.OK)
  post(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) countId: string,
  ) {
    assertPermission(principal, 'inventory.count');
    return this.database.db.transaction(async (tx) => {
      const count = await tx.query.inventoryCounts.findFirst({
        where: and(
          eq(inventoryCounts.organizationId, principal.organizationId),
          eq(inventoryCounts.id, countId),
        ),
      });
      if (!count) throw new DomainError('Inventory count not found', HttpStatus.NOT_FOUND);
      if (count.status === 'POSTED') return { ...count, idempotent: true };
      if (count.status !== 'DRAFT') {
        throw new DomainError('Inventory count cannot be posted', HttpStatus.CONFLICT);
      }
      const items = await tx
        .select()
        .from(inventoryCountItems)
        .where(
          and(
            eq(inventoryCountItems.organizationId, principal.organizationId),
            eq(inventoryCountItems.inventoryCountId, count.id),
          ),
        );
      for (const item of items) {
        const [balance] = await tx
          .select({ quantity: stockBalances.quantity })
          .from(stockBalances)
          .where(
            and(
              eq(stockBalances.organizationId, principal.organizationId),
              eq(stockBalances.warehouseId, count.warehouseId),
              eq(stockBalances.productId, item.productId),
            ),
          )
          .for('update');
        const system = toDecimal(balance?.quantity ?? 0);
        const delta = toDecimal(item.countedQuantity).minus(system);
        if (!delta.isZero()) {
          await applyOnHandDelta(tx, {
            organizationId: principal.organizationId,
            warehouseId: count.warehouseId,
            productId: item.productId,
            delta,
          });
          await recordMovement(tx, {
            organizationId: principal.organizationId,
            warehouseId: count.warehouseId,
            productId: item.productId,
            type: 'ADJUSTMENT',
            quantity: delta,
            idempotencyKey: `inventory-count:${count.id}:${item.productId}`,
            reason: `Inventory count ${count.id}`,
            referenceId: count.id,
            createdBy: principal.userId,
          });
        }
        await tx
          .update(inventoryCountItems)
          .set({ systemQuantity: system.toFixed(4) })
          .where(eq(inventoryCountItems.id, item.id));
      }
      const [posted] = await tx
        .update(inventoryCounts)
        .set({ status: 'POSTED', postedAt: new Date(), updatedAt: new Date() })
        .where(eq(inventoryCounts.id, count.id))
        .returning();
      await tx.insert(auditEvents).values(
        this.audit.event({
          organizationId: principal.organizationId,
          actorUserId: principal.userId,
          action: 'inventory_count.posted',
          entityType: 'inventory_count',
          entityId: count.id,
        }),
      );
      return { ...posted!, idempotent: false };
    });
  }
}

@Module({
  imports: [AuditModule],
  controllers: [InventoryCountsController],
})
export class InventoryCountsModule {}
