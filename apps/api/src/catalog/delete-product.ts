import { Controller, Delete, HttpStatus, Injectable, NotFoundException, Param } from '@nestjs/common';
import { uuidSchema } from '@kommex/contracts';
import { and, eq, sql } from 'drizzle-orm';

import { AuditService } from '../audit/audit.module';
import { domainProblem, ZodValidationPipe } from '../common/http';
import { DatabaseService } from '../database/database.service';
import {
  auditEvents,
  marketplaceStockOutbox,
  priceListItems,
  priceQuantityBreaks,
  productPackages,
  products,
  stockBalances,
  stockPositions,
} from '../database/schema';
import { assertPermission, type AuthenticatedUser } from '../identity/identity.module';
import { CurrentTenant } from '../tenants/tenants.module';

const PRODUCT_IN_USE =
  'This product is already in a sale, purchase, stock movement, fiscal document, or listing';

export function productCannotBeDeleted(input: { history: boolean; stockHeld: boolean }): boolean {
  return input.history || input.stockHeld;
}

function asFlag(value: unknown): boolean {
  return value === true || value === 't' || value === 'true' || value === 1;
}

export function isForeignKeyViolation(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const record = error as { code?: unknown; cause?: { code?: unknown } };
  return record.code === '23503' || record.cause?.code === '23503';
}

function productInUse(): never {
  throw domainProblem('PRODUCT_IN_USE', PRODUCT_IN_USE, HttpStatus.CONFLICT);
}

@Injectable()
export class DeleteProductService {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  async remove(principal: AuthenticatedUser, productId: string): Promise<{ id: string }> {
    assertPermission(principal, 'catalog.delete');
    try {
      return await this.database.db.transaction(async (tx) => {
        const [product] = await tx
          .select({
            id: products.id,
            name: products.name,
            sku: products.sku,
            history: sql<boolean>`(
              exists (
                select 1 from inventory_movements
                where organization_id = ${principal.organizationId} and product_id = ${productId}
              )
              or exists (
                select 1 from sales_order_items
                where organization_id = ${principal.organizationId} and product_id = ${productId}
              )
              or exists (
                select 1 from purchase_order_items
                where organization_id = ${principal.organizationId} and product_id = ${productId}
              )
              or exists (
                select 1 from inventory_transfer_items
                where organization_id = ${principal.organizationId} and product_id = ${productId}
              )
              or exists (
                select 1 from sales_return_items
                where organization_id = ${principal.organizationId} and product_id = ${productId}
              )
              or exists (
                select 1 from purchase_return_items
                where organization_id = ${principal.organizationId} and product_id = ${productId}
              )
              or exists (
                select 1 from picking_task_items
                where organization_id = ${principal.organizationId} and product_id = ${productId}
              )
              or exists (
                select 1 from fiscal_document_items
                where organization_id = ${principal.organizationId} and product_id = ${productId}
              )
              or exists (
                select 1 from inventory_count_items
                where organization_id = ${principal.organizationId} and product_id = ${productId}
              )
              or exists (
                select 1 from marketplace_listings
                where organization_id = ${principal.organizationId} and product_id = ${productId}
              )
            )`,
            stockHeld: sql<boolean>`(
              exists (
                select 1 from stock_balances
                where organization_id = ${principal.organizationId}
                  and product_id = ${productId}
                  and quantity > 0
              )
              or exists (
                select 1 from stock_positions
                where organization_id = ${principal.organizationId}
                  and product_id = ${productId}
                  and quantity > 0
              )
            )`,
          })
          .from(products)
          .where(and(eq(products.organizationId, principal.organizationId), eq(products.id, productId)))
          .limit(1);
        if (!product) throw new NotFoundException('Product not found');
        if (
          productCannotBeDeleted({
            history: asFlag(product.history),
            stockHeld: asFlag(product.stockHeld),
          })
        ) {
          productInUse();
        }

        const scope = and(
          eq(stockPositions.organizationId, principal.organizationId),
          eq(stockPositions.productId, productId),
        );
        await tx.delete(stockPositions).where(scope);
        await tx
          .delete(stockBalances)
          .where(
            and(
              eq(stockBalances.organizationId, principal.organizationId),
              eq(stockBalances.productId, productId),
            ),
          );
        await tx
          .delete(marketplaceStockOutbox)
          .where(
            and(
              eq(marketplaceStockOutbox.organizationId, principal.organizationId),
              eq(marketplaceStockOutbox.productId, productId),
            ),
          );
        await tx
          .delete(productPackages)
          .where(
            and(
              eq(productPackages.organizationId, principal.organizationId),
              eq(productPackages.productId, productId),
            ),
          );
        await tx
          .delete(priceQuantityBreaks)
          .where(
            and(
              eq(priceQuantityBreaks.organizationId, principal.organizationId),
              eq(priceQuantityBreaks.productId, productId),
            ),
          );
        await tx
          .delete(priceListItems)
          .where(
            and(
              eq(priceListItems.organizationId, principal.organizationId),
              eq(priceListItems.productId, productId),
            ),
          );
        await tx.insert(auditEvents).values(
          this.audit.event({
            organizationId: principal.organizationId,
            actorUserId: principal.userId,
            action: 'product.deleted',
            entityType: 'product',
            entityId: product.id,
            payload: { name: product.name, ...(product.sku ? { sku: product.sku } : {}) },
          }),
        );
        await tx
          .delete(products)
          .where(and(eq(products.organizationId, principal.organizationId), eq(products.id, productId)));
        return { id: product.id };
      });
    } catch (error) {
      if (isForeignKeyViolation(error)) productInUse();
      throw error;
    }
  }
}

@Controller('products')
export class ProductDeleteController {
  constructor(private readonly products: DeleteProductService) {}

  @Delete(':id')
  remove(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) productId: string,
  ): Promise<{ id: string }> {
    return this.products.remove(principal, productId);
  }
}
