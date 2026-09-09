import { Body, Controller, Get, HttpStatus, Injectable, Module, Post } from '@nestjs/common';
import {
  CreateInventoryMovementRequest,
  createInventoryMovementRequestSchema,
} from '@kommex/contracts';
import { and, eq, sql } from 'drizzle-orm';
import { AuditModule, AuditService } from '../audit/audit.module';
import { DomainError, ZodValidationPipe } from '../common/http';
import { DatabaseService } from '../database/database.service';
import {
  auditEvents,
  branches,
  inventoryMovements,
  products,
  stockBalances,
  warehouseLocations,
  warehouses,
} from '../database/schema';
import { AuthenticatedUser } from '../identity/identity.module';
import { assertPermission } from '../identity/permissions';
import { CurrentTenant } from '../tenants/tenants.module';
import { applyOnHandDelta, assignStockLocation, lockActiveWarehouse } from './inventory.ledger';
import {
  InventoryLocationsController,
  InventoryLocationsService,
  assertLocationAccepts,
  loadActiveLocations,
  loadWarehouseOccupants,
  withOccupancy,
} from './inventory.locations';
import { InventoryTransfersController, InventoryTransfersService } from './inventory.transfers';
import { suggestPutawayLocation } from './putaway';
import {
  computeSuggestedMinimum,
  loadSalesVelocity,
  resolveEffectiveMinimum,
  SALES_LOOKBACK_DAYS,
} from './replenishment';

@Injectable()
export class InventoryService {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  async stock(organizationId: string) {
    const rows = await this.database.db
      .select({
        warehouseId: stockBalances.warehouseId,
        warehouseName: warehouses.name,
        productId: stockBalances.productId,
        productSku: products.sku,
        productName: products.name,
        productKind: products.kind,
        trackStock: products.trackStock,
        minimumStockMode: products.minimumStockMode,
        coverageDays: products.coverageDays,
        minimumStock: products.minimumStock,
        locationId: stockBalances.locationId,
        locationCode: warehouseLocations.code,
        locationName: warehouseLocations.name,
        storageType: warehouseLocations.storageType,
        quantity: stockBalances.quantity,
        reservedQuantity: stockBalances.reservedQuantity,
        updatedAt: stockBalances.updatedAt,
      })
      .from(stockBalances)
      .innerJoin(
        warehouses,
        and(
          eq(warehouses.organizationId, stockBalances.organizationId),
          eq(warehouses.id, stockBalances.warehouseId),
        ),
      )
      .innerJoin(
        products,
        and(
          eq(products.organizationId, stockBalances.organizationId),
          eq(products.id, stockBalances.productId),
        ),
      )
      .leftJoin(
        warehouseLocations,
        and(
          eq(warehouseLocations.organizationId, stockBalances.organizationId),
          eq(warehouseLocations.warehouseId, stockBalances.warehouseId),
          eq(warehouseLocations.id, stockBalances.locationId),
        ),
      )
      .where(eq(stockBalances.organizationId, organizationId));
    const velocity = await loadSalesVelocity(
      this.database.db,
      organizationId,
      rows.map((row) => row.productId),
    );
    return rows.map((row) => {
      const quantity = Number(row.quantity);
      const reservedQuantity = Number(row.reservedQuantity);
      const quantitySold = velocity.get(row.productId) ?? 0;
      const suggestedMinimum = computeSuggestedMinimum({
        quantitySold,
        coverageDays: row.coverageDays,
      });
      const { effective, source } = resolveEffectiveMinimum({
        trackStock: row.trackStock,
        kind: row.productKind,
        mode: row.minimumStockMode,
        manualMinimum: row.minimumStock === null ? null : Number(row.minimumStock),
        suggestedMinimum,
      });
      return {
        warehouseId: row.warehouseId,
        warehouseName: row.warehouseName,
        productId: row.productId,
        productSku: row.productSku,
        productCode: row.productSku,
        productName: row.productName,
        quantity,
        reservedQuantity,
        availableQuantity: quantity - reservedQuantity,
        locationId: row.locationId,
        locationCode: row.locationCode,
        locationName: row.locationName,
        storageType: row.storageType,
        minimumQuantity: effective,
        suggestedMinimumQuantity: suggestedMinimum,
        minimumStockMode: row.minimumStockMode,
        minimumStockSource: source,
        updatedAt: row.updatedAt,
      };
    });
  }

  async listWarehouses(organizationId: string) {
    const rows = await this.database.db
      .select({
        id: warehouses.id,
        branchId: warehouses.branchId,
        branchName: branches.name,
        name: warehouses.name,
        active: warehouses.active,
        createdAt: warehouses.createdAt,
        updatedAt: warehouses.updatedAt,
      })
      .from(warehouses)
      .innerJoin(
        branches,
        and(
          eq(branches.organizationId, warehouses.organizationId),
          eq(branches.id, warehouses.branchId),
        ),
      )
      .where(eq(warehouses.organizationId, organizationId));

    return rows.map((warehouse) => ({
      ...warehouse,
      createdAt: warehouse.createdAt.toISOString(),
      updatedAt: warehouse.updatedAt.toISOString(),
    }));
  }

  async move(principal: AuthenticatedUser, input: CreateInventoryMovementRequest) {
    if (input.type === 'ADJUSTMENT') {
      assertPermission(principal, 'inventory.adjust');
    }
    return this.database.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(
        hashtext(${principal.organizationId}), hashtext(${input.idempotencyKey})
      )`);
      const existing = await tx.query.inventoryMovements.findFirst({
        where: and(
          eq(inventoryMovements.organizationId, principal.organizationId),
          eq(inventoryMovements.idempotencyKey, input.idempotencyKey),
        ),
      });
      if (existing) return { ...existing, quantity: Number(existing.quantity), idempotent: true };

      await lockActiveWarehouse(tx, principal.organizationId, input.warehouseId);
      const product = await tx.query.products.findFirst({
        where: and(
          eq(products.organizationId, principal.organizationId),
          eq(products.id, input.productId),
          eq(products.active, true),
        ),
      });
      if (!product) throw new DomainError('Product not found', HttpStatus.NOT_FOUND);

      await applyOnHandDelta(tx, {
        organizationId: principal.organizationId,
        warehouseId: input.warehouseId,
        productId: input.productId,
        delta: input.quantity,
      });

      const balance = await tx.query.stockBalances.findFirst({
        where: and(
          eq(stockBalances.organizationId, principal.organizationId),
          eq(stockBalances.warehouseId, input.warehouseId),
          eq(stockBalances.productId, input.productId),
        ),
      });
      const quantityToPlace = Number(balance?.quantity ?? 0);

      let locationId = input.locationId ?? null;
      if (locationId) {
        await assertLocationAccepts(
          tx,
          principal.organizationId,
          input.warehouseId,
          locationId,
          input.productId,
          quantityToPlace,
        );
      } else if (input.type === 'RECEIPT' && balance?.locationId) {
        locationId = balance.locationId;
        await assertLocationAccepts(
          tx,
          principal.organizationId,
          input.warehouseId,
          locationId,
          input.productId,
          quantityToPlace,
        );
      } else if (input.type === 'RECEIPT') {
        const locations = await loadActiveLocations(
          tx,
          principal.organizationId,
          input.warehouseId,
        );
        const occupancy = await loadWarehouseOccupants(
          tx,
          principal.organizationId,
          input.warehouseId,
        );
        const velocity = await loadSalesVelocity(tx, principal.organizationId, [input.productId]);
        const suggestion = suggestPutawayLocation({
          locations: withOccupancy(locations, occupancy),
          preferredLocationId: product.preferredLocationId,
          preferredStorageType: product.preferredStorageType,
          averageDailySales: (velocity.get(input.productId) ?? 0) / SALES_LOOKBACK_DAYS,
          productId: input.productId,
          quantityToPlace,
        });
        locationId = suggestion.location?.id ?? null;
        if (locationId) {
          await assertLocationAccepts(
            tx,
            principal.organizationId,
            input.warehouseId,
            locationId,
            input.productId,
            quantityToPlace,
          );
        }
      }
      if (locationId) {
        await assignStockLocation(tx, {
          organizationId: principal.organizationId,
          warehouseId: input.warehouseId,
          productId: input.productId,
          locationId,
          overwrite: Boolean(input.locationId),
        });
      }

      const movement = (
        await tx
          .insert(inventoryMovements)
          .values({
            organizationId: principal.organizationId,
            warehouseId: input.warehouseId,
            productId: input.productId,
            locationId,
            type: input.type,
            quantity: input.quantity.toFixed(4),
            idempotencyKey: input.idempotencyKey,
            reason: input.reason,
            createdBy: principal.userId,
          })
          .returning()
      )[0]!;
      await tx.insert(auditEvents).values(
        this.audit.event({
          organizationId: principal.organizationId,
          actorUserId: principal.userId,
          action: 'inventory.moved',
          entityType: 'inventory_movement',
          entityId: movement.id,
          payload: { quantity: input.quantity, type: input.type },
        }),
      );
      return { ...movement, quantity: Number(movement.quantity), idempotent: false };
    });
  }
}

@Controller('inventory')
export class InventoryController {
  constructor(private readonly inventory: InventoryService) {}

  @Get('stock')
  stock(@CurrentTenant() principal: AuthenticatedUser) {
    return this.inventory.stock(principal.organizationId);
  }

  @Get('warehouses')
  warehouses(@CurrentTenant() principal: AuthenticatedUser) {
    return this.inventory.listWarehouses(principal.organizationId);
  }

  @Post('movements')
  move(
    @CurrentTenant() principal: AuthenticatedUser,
    @Body(new ZodValidationPipe(createInventoryMovementRequestSchema))
    input: CreateInventoryMovementRequest,
  ) {
    return this.inventory.move(principal, input);
  }
}

@Module({
  imports: [AuditModule],
  controllers: [InventoryController, InventoryTransfersController, InventoryLocationsController],
  providers: [InventoryService, InventoryTransfersService, InventoryLocationsService],
})
export class InventoryModule {}
