import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Injectable,
  Param,
  Post,
} from '@nestjs/common';
import {
  CreateInventoryTransferRequest,
  createInventoryTransferRequestSchema,
  uuidSchema,
} from '@kommex/contracts';
import { and, desc, eq, getTableColumns, inArray, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { AuditService } from '../audit/audit.module';
import { DomainError, ZodValidationPipe } from '../common/http';
import { DatabaseService } from '../database/database.service';
import {
  auditEvents,
  inventoryTransferItems,
  inventoryTransfers,
  products,
  warehouses,
} from '../database/schema';
import { AuthenticatedUser } from '../identity/identity.module';
import { assertPermission } from '../identity/permissions';
import { CurrentTenant } from '../tenants/tenants.module';
import {
  applyOnHandDelta,
  lockActiveWarehouse,
  recordMovement,
  type AppTransaction,
} from './inventory.ledger';

const INVALID_TRANSFER = 'https://kommex.local/problems/invalid-inventory-transfer-transition';
const fromWarehouses = alias(warehouses, 'from_warehouses');
const toWarehouses = alias(warehouses, 'to_warehouses');

type TransferRow = typeof inventoryTransfers.$inferSelect & {
  fromWarehouseName: string;
  toWarehouseName: string;
};
type TransferItemRow = typeof inventoryTransferItems.$inferSelect & {
  productName: string;
  sku: string;
};

function assertCanCloseTransfer(principal: AuthenticatedUser): void {
  assertPermission(principal, 'inventory.transfers.close');
}

function serializeTransfer(transfer: TransferRow, items: TransferItemRow[]) {
  const { organizationId: _organizationId, ...row } = transfer;
  return {
    ...row,
    createdAt: transfer.createdAt.toISOString(),
    updatedAt: transfer.updatedAt.toISOString(),
    completedAt: transfer.completedAt?.toISOString() ?? null,
    canceledAt: transfer.canceledAt?.toISOString() ?? null,
    items: items.map(({ organizationId: _itemOrganizationId, transferId, ...item }) => ({
      ...item,
      quantity: Number(item.quantity),
      createdAt: item.createdAt.toISOString(),
    })),
  };
}

@Injectable()
export class InventoryTransfersService {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  list(organizationId: string) {
    return this.load(organizationId);
  }

  async detail(organizationId: string, transferId: string) {
    const transfer = (await this.load(organizationId, transferId))[0];
    if (!transfer) {
      throw new DomainError('Transfer not found', HttpStatus.NOT_FOUND);
    }
    return transfer;
  }

  async create(principal: AuthenticatedUser, input: CreateInventoryTransferRequest) {
    const result = await this.database.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(
        hashtext(${principal.organizationId}), hashtext(${input.idempotencyKey})
      )`);
      const existing = await tx.query.inventoryTransfers.findFirst({
        columns: { id: true },
        where: and(
          eq(inventoryTransfers.organizationId, principal.organizationId),
          eq(inventoryTransfers.idempotencyKey, input.idempotencyKey),
        ),
      });
      if (existing) {
        return { id: existing.id, idempotent: true };
      }

      const warehouseIds = [input.fromWarehouseId, input.toWarehouseId].sort();
      for (const warehouseId of warehouseIds) {
        await lockActiveWarehouse(tx, principal.organizationId, warehouseId);
      }

      const productIds = input.items.map((item) => item.productId);
      const selectedProducts = await tx
        .select({ id: products.id, trackStock: products.trackStock, kind: products.kind })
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
      if (selectedProducts.some((product) => !product.trackStock || product.kind === 'SERVICE')) {
        throw new DomainError('Only stock-tracked products can be transferred');
      }

      const transfer = (
        await tx
          .insert(inventoryTransfers)
          .values({
            organizationId: principal.organizationId,
            fromWarehouseId: input.fromWarehouseId,
            toWarehouseId: input.toWarehouseId,
            idempotencyKey: input.idempotencyKey,
            notes: input.notes,
            createdBy: principal.userId,
          })
          .returning()
      )[0]!;
      await tx.insert(inventoryTransferItems).values(
        input.items.map((item) => ({
          organizationId: principal.organizationId,
          transferId: transfer.id,
          productId: item.productId,
          quantity: item.quantity.toFixed(4),
        })),
      );
      await tx.insert(auditEvents).values(
        this.audit.event({
          organizationId: principal.organizationId,
          actorUserId: principal.userId,
          action: 'inventory_transfer.created',
          entityType: 'inventory_transfer',
          entityId: transfer.id,
        }),
      );
      return { id: transfer.id, idempotent: false };
    });
    return {
      ...(await this.detail(principal.organizationId, result.id)),
      idempotent: result.idempotent,
    };
  }

  async complete(principal: AuthenticatedUser, transferId: string) {
    assertCanCloseTransfer(principal);
    const idempotent = await this.database.db.transaction(async (tx) => {
      await this.lockTransfer(tx, principal.organizationId, transferId);
      const transfer = await tx.query.inventoryTransfers.findFirst({
        where: and(
          eq(inventoryTransfers.organizationId, principal.organizationId),
          eq(inventoryTransfers.id, transferId),
        ),
      });
      if (!transfer) {
        throw new DomainError('Transfer not found', HttpStatus.NOT_FOUND);
      }
      if (transfer.status === 'COMPLETED') {
        return true;
      }
      if (transfer.status !== 'DRAFT') {
        throw new DomainError(
          'Only draft transfers can be completed',
          HttpStatus.CONFLICT,
          INVALID_TRANSFER,
        );
      }

      const warehouseIds = [transfer.fromWarehouseId, transfer.toWarehouseId].sort();
      for (const warehouseId of warehouseIds) {
        await lockActiveWarehouse(tx, principal.organizationId, warehouseId);
      }

      const items = await tx
        .select()
        .from(inventoryTransferItems)
        .where(
          and(
            eq(inventoryTransferItems.organizationId, principal.organizationId),
            eq(inventoryTransferItems.transferId, transferId),
          ),
        )
        .orderBy(inventoryTransferItems.productId);

      for (const item of items) {
        await applyOnHandDelta(tx, {
          organizationId: principal.organizationId,
          warehouseId: transfer.fromWarehouseId,
          productId: item.productId,
          delta: `-${item.quantity}`,
        });
        await applyOnHandDelta(tx, {
          organizationId: principal.organizationId,
          warehouseId: transfer.toWarehouseId,
          productId: item.productId,
          delta: item.quantity,
        });
        await recordMovement(tx, {
          organizationId: principal.organizationId,
          warehouseId: transfer.fromWarehouseId,
          productId: item.productId,
          type: 'TRANSFER',
          quantity: `-${item.quantity}`,
          idempotencyKey: `transfer:${transfer.id}:out:${item.productId}`,
          reason: `Transfer ${transfer.number} outbound`,
          referenceId: transfer.id,
          createdBy: principal.userId,
        });
        await recordMovement(tx, {
          organizationId: principal.organizationId,
          warehouseId: transfer.toWarehouseId,
          productId: item.productId,
          type: 'TRANSFER',
          quantity: item.quantity,
          idempotencyKey: `transfer:${transfer.id}:in:${item.productId}`,
          reason: `Transfer ${transfer.number} inbound`,
          referenceId: transfer.id,
          createdBy: principal.userId,
        });
      }

      await tx
        .update(inventoryTransfers)
        .set({
          status: 'COMPLETED',
          completedBy: principal.userId,
          completedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(inventoryTransfers.organizationId, principal.organizationId),
            eq(inventoryTransfers.id, transferId),
          ),
        );
      await tx.insert(auditEvents).values(
        this.audit.event({
          organizationId: principal.organizationId,
          actorUserId: principal.userId,
          action: 'inventory_transfer.completed',
          entityType: 'inventory_transfer',
          entityId: transferId,
        }),
      );
      return false;
    });
    return { ...(await this.detail(principal.organizationId, transferId)), idempotent };
  }

  async cancel(principal: AuthenticatedUser, transferId: string) {
    assertCanCloseTransfer(principal);
    const idempotent = await this.database.db.transaction(async (tx) => {
      await this.lockTransfer(tx, principal.organizationId, transferId);
      const transfer = await tx.query.inventoryTransfers.findFirst({
        where: and(
          eq(inventoryTransfers.organizationId, principal.organizationId),
          eq(inventoryTransfers.id, transferId),
        ),
      });
      if (!transfer) {
        throw new DomainError('Transfer not found', HttpStatus.NOT_FOUND);
      }
      if (transfer.status === 'CANCELED') {
        return true;
      }
      if (transfer.status !== 'DRAFT') {
        throw new DomainError(
          'Only draft transfers can be canceled',
          HttpStatus.CONFLICT,
          INVALID_TRANSFER,
        );
      }
      await tx
        .update(inventoryTransfers)
        .set({
          status: 'CANCELED',
          canceledBy: principal.userId,
          canceledAt: new Date(),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(inventoryTransfers.organizationId, principal.organizationId),
            eq(inventoryTransfers.id, transferId),
          ),
        );
      await tx.insert(auditEvents).values(
        this.audit.event({
          organizationId: principal.organizationId,
          actorUserId: principal.userId,
          action: 'inventory_transfer.canceled',
          entityType: 'inventory_transfer',
          entityId: transferId,
        }),
      );
      return false;
    });
    return { ...(await this.detail(principal.organizationId, transferId)), idempotent };
  }

  private async load(organizationId: string, transferId?: string) {
    const transfers = await this.database.db
      .select({
        ...getTableColumns(inventoryTransfers),
        fromWarehouseName: fromWarehouses.name,
        toWarehouseName: toWarehouses.name,
      })
      .from(inventoryTransfers)
      .innerJoin(
        fromWarehouses,
        and(
          eq(fromWarehouses.organizationId, inventoryTransfers.organizationId),
          eq(fromWarehouses.id, inventoryTransfers.fromWarehouseId),
        ),
      )
      .innerJoin(
        toWarehouses,
        and(
          eq(toWarehouses.organizationId, inventoryTransfers.organizationId),
          eq(toWarehouses.id, inventoryTransfers.toWarehouseId),
        ),
      )
      .where(
        transferId
          ? and(
              eq(inventoryTransfers.organizationId, organizationId),
              eq(inventoryTransfers.id, transferId),
            )
          : eq(inventoryTransfers.organizationId, organizationId),
      )
      .orderBy(desc(inventoryTransfers.createdAt));
    if (!transfers.length) return [];

    const items = await this.database.db
      .select({
        ...getTableColumns(inventoryTransferItems),
        productName: products.name,
        sku: products.sku,
      })
      .from(inventoryTransferItems)
      .innerJoin(
        products,
        and(
          eq(products.organizationId, inventoryTransferItems.organizationId),
          eq(products.id, inventoryTransferItems.productId),
        ),
      )
      .where(
        and(
          eq(inventoryTransferItems.organizationId, organizationId),
          inArray(
            inventoryTransferItems.transferId,
            transfers.map((transfer) => transfer.id),
          ),
        ),
      )
      .orderBy(inventoryTransferItems.productId);

    return transfers.map((transfer) =>
      serializeTransfer(
        transfer,
        items.filter((item) => item.transferId === transfer.id),
      ),
    );
  }

  private async lockTransfer(tx: AppTransaction, organizationId: string, transferId: string) {
    const locked = await tx.execute(sql`
      select id from inventory_transfers
      where organization_id = ${organizationId} and id = ${transferId}
      for update
    `);
    if (locked.rowCount !== 1) {
      throw new DomainError('Transfer not found', HttpStatus.NOT_FOUND);
    }
  }
}

@Controller('inventory/transfers')
export class InventoryTransfersController {
  constructor(private readonly transfers: InventoryTransfersService) {}

  @Get()
  list(@CurrentTenant() principal: AuthenticatedUser) {
    return this.transfers.list(principal.organizationId);
  }

  @Get(':id')
  detail(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
  ) {
    return this.transfers.detail(principal.organizationId, id);
  }

  @Post()
  create(
    @CurrentTenant() principal: AuthenticatedUser,
    @Body(new ZodValidationPipe(createInventoryTransferRequestSchema))
    input: CreateInventoryTransferRequest,
  ) {
    return this.transfers.create(principal, input);
  }

  @Post(':id/complete')
  @HttpCode(HttpStatus.OK)
  complete(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
  ) {
    return this.transfers.complete(principal, id);
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
  ) {
    return this.transfers.cancel(principal, id);
  }
}
