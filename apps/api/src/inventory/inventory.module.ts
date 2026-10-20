import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Injectable,
  Module,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import {
  CreateWarehouseRequest,
  CreateInventoryMovementRequest,
  UpdateWarehouseRequest,
  createWarehouseRequestSchema,
  createInventoryMovementRequestSchema,
  updateWarehouseRequestSchema,
  uuidSchema,
} from '@kommex/contracts';
import { and, eq, inArray, ne, or, sql } from 'drizzle-orm';
import { AuditModule, AuditService } from '../audit/audit.module';
import { DomainError, ZodValidationPipe } from '../common/http';
import { DatabaseService } from '../database/database.service';
import {
  auditEvents,
  branches,
  cashRegisters,
  cashSessions,
  inventoryMovements,
  inventoryTransfers,
  products,
  purchaseOrders,
  salesOrders,
  stockBalances,
  warehouseLocations,
  warehouses,
} from '../database/schema';
import { AuthenticatedUser } from '../identity/identity.module';
import { assertPermission } from '../identity/permissions';
import { CurrentTenant } from '../tenants/tenants.module';
import {
  applyOnHandDelta,
  applyPositionDelta,
  assignStockLocation,
  lockActiveWarehouse,
} from './inventory.ledger';
import { toDecimal } from '../common/numeric';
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

function warehouseProfile(input: Partial<CreateWarehouseRequest>): Record<string, string | null> {
  const entries: Array<[string, string | null | undefined]> = [
    ['code', input.code],
    ['description', input.description],
    ['zipCode', input.zipCode],
    ['street', input.street],
    ['number', input.number],
    ['complement', input.complement],
    ['district', input.district],
    ['city', input.city],
    ['state', input.state === undefined ? undefined : input.state?.toUpperCase() ?? null],
    ['contactName', input.contactName],
    ['phone', input.phone],
    ['notes', input.notes],
  ];
  return Object.fromEntries(entries.filter((entry): entry is [string, string | null] => entry[1] !== undefined));
}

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
        locationAisle: warehouseLocations.aisle,
        locationRack: warehouseLocations.rack,
        locationShelf: warehouseLocations.shelf,
        locationBin: warehouseLocations.bin,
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
        locationAisle: row.locationAisle,
        locationRack: row.locationRack,
        locationShelf: row.locationShelf,
        locationBin: row.locationBin,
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
        code: warehouses.code,
        description: warehouses.description,
        zipCode: warehouses.zipCode,
        street: warehouses.street,
        number: warehouses.number,
        complement: warehouses.complement,
        district: warehouses.district,
        city: warehouses.city,
        state: warehouses.state,
        contactName: warehouses.contactName,
        phone: warehouses.phone,
        notes: warehouses.notes,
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

  async createWarehouse(principal: AuthenticatedUser, input: CreateWarehouseRequest) {
    assertPermission(principal, 'organization.write');
    const branch = await this.database.db.query.branches.findFirst({
      where: and(
        eq(branches.organizationId, principal.organizationId),
        eq(branches.id, input.branchId),
        eq(branches.active, true),
      ),
    });
    if (!branch) throw new DomainError('Branch not found', HttpStatus.NOT_FOUND);
    const duplicate = await this.database.db.query.warehouses.findFirst({
      where: and(
        eq(warehouses.organizationId, principal.organizationId),
        sql`lower(${warehouses.name}) = lower(${input.name})`,
      ),
    });
    if (duplicate) throw new DomainError('Warehouse name already exists', HttpStatus.CONFLICT);

    const [created] = await this.database.db
      .insert(warehouses)
      .values({
        organizationId: principal.organizationId,
        branchId: input.branchId,
        name: input.name,
        ...warehouseProfile(input),
      })
      .returning();
    await this.database.db.insert(auditEvents).values(
      this.audit.event({
        organizationId: principal.organizationId,
        actorUserId: principal.userId,
        action: 'warehouse.created',
        entityType: 'warehouse',
        entityId: created!.id,
        payload: { branchId: input.branchId, name: input.name },
      }),
    );
    return { ...created, branchName: branch.name };
  }

  async updateWarehouse(
    principal: AuthenticatedUser,
    warehouseId: string,
    input: UpdateWarehouseRequest,
  ) {
    assertPermission(principal, 'organization.write');
    const warehouse = await this.database.db.query.warehouses.findFirst({
      where: and(
        eq(warehouses.organizationId, principal.organizationId),
        eq(warehouses.id, warehouseId),
      ),
    });
    if (!warehouse) throw new DomainError('Warehouse not found', HttpStatus.NOT_FOUND);

    if (input.name && input.name.toLocaleLowerCase() !== warehouse.name.toLocaleLowerCase()) {
      const duplicate = await this.database.db.query.warehouses.findFirst({
        where: and(
          eq(warehouses.organizationId, principal.organizationId),
          ne(warehouses.id, warehouseId),
          sql`lower(${warehouses.name}) = lower(${input.name})`,
        ),
      });
      if (duplicate) throw new DomainError('Warehouse name already exists', HttpStatus.CONFLICT);
    }
    if (input.active === false && warehouse.active) {
      await this.assertWarehouseCanDeactivate(principal.organizationId, warehouseId);
    }

    const [updated] = await this.database.db
      .update(warehouses)
      .set({
        ...(input.name ? { name: input.name } : {}),
        ...(input.active === undefined ? {} : { active: input.active }),
        ...warehouseProfile(input),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(warehouses.organizationId, principal.organizationId),
          eq(warehouses.id, warehouseId),
        ),
      )
      .returning();
    await this.database.db.insert(auditEvents).values(
      this.audit.event({
        organizationId: principal.organizationId,
        actorUserId: principal.userId,
        action: 'warehouse.updated',
        entityType: 'warehouse',
        entityId: warehouseId,
        payload: input,
      }),
    );
    return updated;
  }

  private async assertWarehouseCanDeactivate(organizationId: string, warehouseId: string) {
    const balance = await this.database.db.query.stockBalances.findFirst({
      where: and(
        eq(stockBalances.organizationId, organizationId),
        eq(stockBalances.warehouseId, warehouseId),
        or(ne(stockBalances.quantity, '0'), ne(stockBalances.reservedQuantity, '0')),
      ),
    });
    if (balance) {
      throw new DomainError(
        'Warehouse with stock or reservations cannot be deactivated',
        HttpStatus.CONFLICT,
      );
    }
    const [openCash] = await this.database.db
      .select({ id: cashSessions.id })
      .from(cashSessions)
      .innerJoin(
        cashRegisters,
        and(
          eq(cashRegisters.organizationId, cashSessions.organizationId),
          eq(cashRegisters.id, cashSessions.registerId),
        ),
      )
      .where(
        and(
          eq(cashSessions.organizationId, organizationId),
          eq(cashRegisters.warehouseId, warehouseId),
          eq(cashSessions.status, 'OPEN'),
        ),
      )
      .limit(1);
    if (openCash) {
      throw new DomainError('Warehouse with an open cash session cannot be deactivated', HttpStatus.CONFLICT);
    }
    const [sale, purchase, transfer] = await Promise.all([
      this.database.db.query.salesOrders.findFirst({
        where: and(
          eq(salesOrders.organizationId, organizationId),
          eq(salesOrders.warehouseId, warehouseId),
          inArray(salesOrders.status, ['DRAFT', 'RESERVED', 'PICKING']),
        ),
      }),
      this.database.db.query.purchaseOrders.findFirst({
        where: and(
          eq(purchaseOrders.organizationId, organizationId),
          eq(purchaseOrders.warehouseId, warehouseId),
          inArray(purchaseOrders.status, ['DRAFT', 'APPROVED']),
        ),
      }),
      this.database.db.query.inventoryTransfers.findFirst({
        where: and(
          eq(inventoryTransfers.organizationId, organizationId),
          or(
            eq(inventoryTransfers.fromWarehouseId, warehouseId),
            eq(inventoryTransfers.toWarehouseId, warehouseId),
          ),
          eq(inventoryTransfers.status, 'DRAFT'),
        ),
      }),
    ]);
    if (sale || purchase || transfer) {
      throw new DomainError(
        'Warehouse with pending operations cannot be deactivated',
        HttpStatus.CONFLICT,
      );
    }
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

      const delta = toDecimal(input.quantity);
      await applyOnHandDelta(tx, {
        organizationId: principal.organizationId,
        warehouseId: input.warehouseId,
        productId: input.productId,
        delta,
        ...(delta.isNegative() && input.locationId ? { locationId: input.locationId } : {}),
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
        if (delta.isPositive()) {
          await applyPositionDelta(tx, {
            organizationId: principal.organizationId,
            warehouseId: input.warehouseId,
            productId: input.productId,
            locationId,
            delta,
          });
        }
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

  @Post('warehouses')
  createWarehouse(
    @CurrentTenant() principal: AuthenticatedUser,
    @Body(new ZodValidationPipe(createWarehouseRequestSchema)) input: CreateWarehouseRequest,
  ) {
    return this.inventory.createWarehouse(principal, input);
  }

  @Patch('warehouses/:id')
  updateWarehouse(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) warehouseId: string,
    @Body(new ZodValidationPipe(updateWarehouseRequestSchema)) input: UpdateWarehouseRequest,
  ) {
    return this.inventory.updateWarehouse(principal, warehouseId, input);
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
