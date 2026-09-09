import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Injectable,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  CreateWarehouseLocationRequest,
  createWarehouseLocationRequestSchema,
  UpdateWarehouseLocationRequest,
  updateWarehouseLocationRequestSchema,
  uuidSchema,
} from '@kommex/contracts';
import { and, desc, eq, getTableColumns, sql } from 'drizzle-orm';
import { AuditService } from '../audit/audit.module';
import { DomainError, ZodValidationPipe } from '../common/http';
import { DatabaseService } from '../database/database.service';
import {
  auditEvents,
  products,
  stockBalances,
  warehouseLocations,
  warehouses,
} from '../database/schema';
import { AuthenticatedUser } from '../identity/identity.module';
import { assertPermission } from '../identity/permissions';
import { CurrentTenant } from '../tenants/tenants.module';
import { locationCanAccept, occupiedQuantity, type LocationOccupantSnapshot } from './occupancy';
import { suggestPutawayLocation, type PutawayLocation } from './putaway';
import { loadSalesVelocity, SALES_LOOKBACK_DAYS } from './replenishment';
import type { AppTransaction } from './inventory.ledger';

function assertCanWriteLocations(principal: AuthenticatedUser): void {
  assertPermission(principal, 'inventory.locations.write');
}

function toCapacity(value: string | null): number | null {
  return value == null ? null : Number(value);
}

function serializeOccupants(occupants: LocationOccupantSnapshot[]) {
  return occupants.map((occupant) => ({
    productId: occupant.productId,
    productName: occupant.productName ?? '',
    sku: occupant.sku ?? null,
    quantity: occupant.quantity,
  }));
}

function serializeLocation(
  row: typeof warehouseLocations.$inferSelect & { warehouseName: string },
  occupants: LocationOccupantSnapshot[] = [],
) {
  const { organizationId: _organizationId, ...location } = row;
  const occupied = occupiedQuantity(occupants);
  const capacity = toCapacity(row.capacityQuantity);
  return {
    ...location,
    occupancyMode: row.occupancyMode,
    capacityQuantity: capacity,
    occupiedQuantity: occupied,
    remainingQuantity: capacity == null ? null : Math.max(0, capacity - occupied),
    occupantCount: occupants.filter((occupant) => occupant.quantity > 0).length,
    empty: occupied <= 0,
    occupants: serializeOccupants(occupants),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function loadWarehouseOccupants(
  tx: AppTransaction | DatabaseService['db'],
  organizationId: string,
  warehouseId?: string,
): Promise<Map<string, LocationOccupantSnapshot[]>> {
  const rows = await tx
    .select({
      locationId: stockBalances.locationId,
      productId: stockBalances.productId,
      productName: products.name,
      sku: products.sku,
      quantity: stockBalances.quantity,
    })
    .from(stockBalances)
    .innerJoin(
      products,
      and(
        eq(products.organizationId, stockBalances.organizationId),
        eq(products.id, stockBalances.productId),
      ),
    )
    .where(
      warehouseId
        ? and(
            eq(stockBalances.organizationId, organizationId),
            eq(stockBalances.warehouseId, warehouseId),
            sql`${stockBalances.locationId} is not null`,
            sql`${stockBalances.quantity} > 0`,
          )
        : and(
            eq(stockBalances.organizationId, organizationId),
            sql`${stockBalances.locationId} is not null`,
            sql`${stockBalances.quantity} > 0`,
          ),
    );
  const occupancy = new Map<string, LocationOccupantSnapshot[]>();
  for (const row of rows) {
    if (!row.locationId) continue;
    const current = occupancy.get(row.locationId) ?? [];
    current.push({
      productId: row.productId,
      productName: row.productName,
      sku: row.sku,
      quantity: Number(row.quantity),
    });
    occupancy.set(row.locationId, current);
  }
  return occupancy;
}

export function withOccupancy(
  locations: Array<typeof warehouseLocations.$inferSelect>,
  occupancy: Map<string, LocationOccupantSnapshot[]>,
): PutawayLocation[] {
  return locations.map((location) => ({
    id: location.id,
    storageType: location.storageType,
    isDefault: location.isDefault,
    active: location.active,
    occupancyMode: location.occupancyMode,
    capacityQuantity: toCapacity(location.capacityQuantity),
    occupants: occupancy.get(location.id) ?? [],
  }));
}

export async function assertLocationAccepts(
  tx: AppTransaction,
  organizationId: string,
  warehouseId: string,
  locationId: string,
  productId: string,
  quantityToPlace: number,
): Promise<void> {
  await lockLocationInWarehouse(tx, organizationId, warehouseId, locationId);
  const location = await tx.query.warehouseLocations.findFirst({
    where: and(
      eq(warehouseLocations.organizationId, organizationId),
      eq(warehouseLocations.warehouseId, warehouseId),
      eq(warehouseLocations.id, locationId),
    ),
  });
  if (!location) {
    throw new DomainError('Warehouse location not found', HttpStatus.NOT_FOUND);
  }
  const occupancy = await loadWarehouseOccupants(tx, organizationId, warehouseId);
  const result = locationCanAccept({
    occupancyMode: location.occupancyMode,
    capacityQuantity: toCapacity(location.capacityQuantity),
    occupants: occupancy.get(locationId) ?? [],
    productId,
    quantityToPlace,
  });
  if (!result.ok) {
    throw new DomainError(result.reason, HttpStatus.CONFLICT);
  }
}

function toCapacityInput(value: number | null | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  return value == null ? null : value.toFixed(4);
}

export async function loadActiveLocations(
  tx: AppTransaction | DatabaseService['db'],
  organizationId: string,
  warehouseId: string,
) {
  return tx
    .select()
    .from(warehouseLocations)
    .where(
      and(
        eq(warehouseLocations.organizationId, organizationId),
        eq(warehouseLocations.warehouseId, warehouseId),
        eq(warehouseLocations.active, true),
      ),
    );
}

export async function lockLocationInWarehouse(
  tx: AppTransaction,
  organizationId: string,
  warehouseId: string,
  locationId: string,
) {
  const locked = await tx.execute(sql`
    select id from warehouse_locations
    where organization_id = ${organizationId}
      and warehouse_id = ${warehouseId}
      and id = ${locationId}
      and active = true
    for update
  `);
  if (locked.rowCount !== 1) {
    throw new DomainError('Warehouse location not found', HttpStatus.NOT_FOUND);
  }
}

@Injectable()
export class InventoryLocationsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  async list(organizationId: string, warehouseId?: string) {
    const rows = await this.database.db
      .select({
        ...getTableColumns(warehouseLocations),
        warehouseName: warehouses.name,
      })
      .from(warehouseLocations)
      .innerJoin(
        warehouses,
        and(
          eq(warehouses.organizationId, warehouseLocations.organizationId),
          eq(warehouses.id, warehouseLocations.warehouseId),
        ),
      )
      .where(
        warehouseId
          ? and(
              eq(warehouseLocations.organizationId, organizationId),
              eq(warehouseLocations.warehouseId, warehouseId),
            )
          : eq(warehouseLocations.organizationId, organizationId),
      )
      .orderBy(desc(warehouseLocations.createdAt));
    const occupancy = await loadWarehouseOccupants(this.database.db, organizationId, warehouseId);
    return rows.map((row) => serializeLocation(row, occupancy.get(row.id) ?? []));
  }

  async create(principal: AuthenticatedUser, input: CreateWarehouseLocationRequest) {
    assertCanWriteLocations(principal);
    return this.database.db.transaction(async (tx) => {
      const warehouse = await tx.query.warehouses.findFirst({
        where: and(
          eq(warehouses.organizationId, principal.organizationId),
          eq(warehouses.id, input.warehouseId),
        ),
      });
      if (!warehouse) {
        throw new DomainError('Warehouse not found', HttpStatus.NOT_FOUND);
      }
      if (input.isDefault) {
        await tx
          .update(warehouseLocations)
          .set({ isDefault: false, updatedAt: new Date() })
          .where(
            and(
              eq(warehouseLocations.organizationId, principal.organizationId),
              eq(warehouseLocations.warehouseId, input.warehouseId),
              eq(warehouseLocations.isDefault, true),
            ),
          );
      }
      const location = (
        await tx
          .insert(warehouseLocations)
          .values({
            organizationId: principal.organizationId,
            warehouseId: input.warehouseId,
            code: input.code.trim(),
            name: input.name.trim(),
            storageType: input.storageType ?? 'GENERAL',
            occupancyMode: input.occupancyMode ?? 'SHARED',
            capacityQuantity: toCapacityInput(input.capacityQuantity) ?? null,
            aisle: input.aisle,
            rack: input.rack,
            shelf: input.shelf,
            bin: input.bin,
            isDefault: input.isDefault ?? false,
            active: input.active ?? true,
          })
          .returning()
      )[0]!;
      await tx.insert(auditEvents).values(
        this.audit.event({
          organizationId: principal.organizationId,
          actorUserId: principal.userId,
          action: 'warehouse_location.created',
          entityType: 'warehouse_location',
          entityId: location.id,
        }),
      );
      return serializeLocation({ ...location, warehouseName: warehouse.name });
    });
  }

  async update(
    principal: AuthenticatedUser,
    locationId: string,
    input: UpdateWarehouseLocationRequest,
  ) {
    assertCanWriteLocations(principal);
    return this.database.db.transaction(async (tx) => {
      const existing = await tx.query.warehouseLocations.findFirst({
        where: and(
          eq(warehouseLocations.organizationId, principal.organizationId),
          eq(warehouseLocations.id, locationId),
        ),
      });
      if (!existing) {
        throw new DomainError('Warehouse location not found', HttpStatus.NOT_FOUND);
      }
      if (input.isDefault) {
        await tx
          .update(warehouseLocations)
          .set({ isDefault: false, updatedAt: new Date() })
          .where(
            and(
              eq(warehouseLocations.organizationId, principal.organizationId),
              eq(warehouseLocations.warehouseId, existing.warehouseId),
              eq(warehouseLocations.isDefault, true),
            ),
          );
      }
      const { capacityQuantity, ...rest } = input;
      const location = (
        await tx
          .update(warehouseLocations)
          .set({
            ...rest,
            capacityQuantity: toCapacityInput(capacityQuantity),
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(warehouseLocations.organizationId, principal.organizationId),
              eq(warehouseLocations.id, locationId),
            ),
          )
          .returning()
      )[0]!;
      const warehouse = await tx.query.warehouses.findFirst({
        where: and(
          eq(warehouses.organizationId, principal.organizationId),
          eq(warehouses.id, location.warehouseId),
        ),
      });
      await tx.insert(auditEvents).values(
        this.audit.event({
          organizationId: principal.organizationId,
          actorUserId: principal.userId,
          action: 'warehouse_location.updated',
          entityType: 'warehouse_location',
          entityId: location.id,
          payload: { changedFields: Object.keys(input).sort() },
        }),
      );
      return serializeLocation({ ...location, warehouseName: warehouse?.name ?? '' });
    });
  }

  async suggest(
    organizationId: string,
    warehouseId: string,
    productId: string,
    quantityToPlace = 0,
  ) {
    const warehouse = await this.database.db.query.warehouses.findFirst({
      where: and(eq(warehouses.organizationId, organizationId), eq(warehouses.id, warehouseId)),
    });
    if (!warehouse) {
      throw new DomainError('Warehouse not found', HttpStatus.NOT_FOUND);
    }
    const product = await this.database.db.query.products.findFirst({
      where: and(eq(products.organizationId, organizationId), eq(products.id, productId)),
    });
    if (!product) {
      throw new DomainError('Product not found', HttpStatus.NOT_FOUND);
    }
    const locations = await loadActiveLocations(this.database.db, organizationId, warehouseId);
    const occupancy = await loadWarehouseOccupants(this.database.db, organizationId, warehouseId);
    const velocity = await loadSalesVelocity(this.database.db, organizationId, [productId]);
    const quantitySold = velocity.get(productId) ?? 0;
    const suggestion = suggestPutawayLocation({
      locations: withOccupancy(locations, occupancy),
      preferredLocationId: product.preferredLocationId,
      preferredStorageType: product.preferredStorageType,
      averageDailySales: quantitySold / SALES_LOOKBACK_DAYS,
      productId,
      quantityToPlace,
    });
    const selected = suggestion.location
      ? locations.find((location) => location.id === suggestion.location?.id)
      : undefined;
    const location = selected
      ? serializeLocation(
          {
            ...selected,
            warehouseName: warehouse.name,
          },
          occupancy.get(selected.id) ?? [],
        )
      : null;
    return {
      location,
      storageType: suggestion.storageType,
      reason: suggestion.reason,
    };
  }
}

@Controller('inventory/locations')
export class InventoryLocationsController {
  constructor(private readonly locations: InventoryLocationsService) {}

  @Get()
  list(@CurrentTenant() principal: AuthenticatedUser, @Query('warehouseId') warehouseId?: string) {
    if (warehouseId && !uuidSchema.safeParse(warehouseId).success) {
      throw new DomainError('warehouseId must be a UUID');
    }
    return this.locations.list(principal.organizationId, warehouseId);
  }

  @Get('suggest')
  suggest(
    @CurrentTenant() principal: AuthenticatedUser,
    @Query('warehouseId') warehouseId: string,
    @Query('productId') productId: string,
    @Query('quantity') quantity?: string,
  ) {
    if (!uuidSchema.safeParse(warehouseId).success || !uuidSchema.safeParse(productId).success) {
      throw new DomainError('warehouseId and productId must be UUIDs');
    }
    const quantityToPlace = quantity === undefined || quantity === '' ? 0 : Number(quantity);
    if (
      quantity !== undefined &&
      quantity !== '' &&
      (!Number.isFinite(quantityToPlace) || quantityToPlace < 0)
    ) {
      throw new DomainError('quantity must be a non-negative number');
    }
    return this.locations.suggest(
      principal.organizationId,
      warehouseId,
      productId,
      quantityToPlace,
    );
  }

  @Post()
  create(
    @CurrentTenant() principal: AuthenticatedUser,
    @Body(new ZodValidationPipe(createWarehouseLocationRequestSchema))
    input: CreateWarehouseLocationRequest,
  ) {
    return this.locations.create(principal, input);
  }

  @Patch(':id')
  update(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) locationId: string,
    @Body(new ZodValidationPipe(updateWarehouseLocationRequestSchema))
    input: UpdateWarehouseLocationRequest,
  ) {
    return this.locations.update(principal, locationId, input);
  }
}
