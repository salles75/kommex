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
  Query,
} from '@nestjs/common';
import {
  ApplyPriceListMarkupRequest,
  applyPriceListMarkupRequestSchema,
  CreatePriceListRequest,
  createPriceListRequestSchema,
  ResolvePriceQuery,
  resolvePriceQuerySchema,
  UpdatePriceListRequest,
  updatePriceListRequestSchema,
  uuidSchema,
} from '@kommex/contracts';
import Decimal from 'decimal.js';
import { and, desc, eq, getTableColumns, inArray, isNotNull, ne, sql } from 'drizzle-orm';
import { AuditModule, AuditService } from '../audit/audit.module';
import { DomainError, ZodValidationPipe } from '../common/http';
import { databaseDecimal } from '../common/numeric';
import { priceFromMarkup } from './markup';
import { quoteProfit } from './profit';
import { SalePreviewController } from './sale-preview.controller';
import { DatabaseService } from '../database/database.service';
import {
  auditEvents,
  priceListItems,
  priceLists,
  productPackages,
  products,
} from '../database/schema';
import {
  assertPermission,
  assertPrivilegedFieldChanges,
  AuthenticatedUser,
  can,
} from '../identity/identity.module';
import { resolveUnitPrice } from './price-resolve';
import { quoteSaleUnitPrice } from './sale-price';
import { CurrentTenant } from '../tenants/tenants.module';
import { PriceBreaksController } from './breaks.controller';

const protectedPriceListFields = [
  'code',
  'kind',
  'isDefault',
  'maxDiscountPercent',
  'markupPercent',
  'status',
  'items',
] as const;

type PriceListRow = typeof priceLists.$inferSelect;
type PriceListItemRow = typeof priceListItems.$inferSelect & {
  productName: string;
  sku: string;
};

function serializePriceList(list: PriceListRow, items?: PriceListItemRow[]) {
  const { organizationId: _organizationId, ...priceList } = list;
  return {
    ...priceList,
    maxDiscountPercent: list.maxDiscountPercent === null ? null : Number(list.maxDiscountPercent),
    markupPercent: list.markupPercent === null ? null : Number(list.markupPercent),
    createdAt: list.createdAt.toISOString(),
    updatedAt: list.updatedAt.toISOString(),
    ...(items
      ? {
          items: items.map(({ organizationId: _itemOrganizationId, priceListId, ...item }) => ({
            ...item,
            price: Number(item.price),
            createdAt: item.createdAt.toISOString(),
            updatedAt: item.updatedAt.toISOString(),
          })),
        }
      : {}),
  };
}

@Injectable()
export class PricingService {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  async list(organizationId: string) {
    const rows = await this.database.db
      .select()
      .from(priceLists)
      .where(eq(priceLists.organizationId, organizationId))
      .orderBy(desc(priceLists.createdAt));
    return rows.map((row) => serializePriceList(row));
  }

  async detail(organizationId: string, priceListId: string) {
    const list = (
      await this.database.db
        .select()
        .from(priceLists)
        .where(and(eq(priceLists.organizationId, organizationId), eq(priceLists.id, priceListId)))
        .limit(1)
    )[0];
    if (!list) {
      throw new DomainError('Price list not found', HttpStatus.NOT_FOUND);
    }
    const items = await this.loadItems(organizationId, [priceListId]);
    return serializePriceList(list, items);
  }

  async resolve(principal: AuthenticatedUser, query: ResolvePriceQuery) {
    return this.database.db.transaction(async (tx) => {
      let quantity: Decimal.Value = query.quantity ?? 1;
      if (query.packageId) {
        const productPackage = await tx.query.productPackages.findFirst({
          where: and(
            eq(productPackages.organizationId, principal.organizationId),
            eq(productPackages.id, query.packageId),
          ),
        });
        if (!productPackage || productPackage.productId !== query.productId) {
          throw new DomainError('Package not found', HttpStatus.NOT_FOUND);
        }
        quantity = new Decimal(query.quantity ?? 1).mul(productPackage.factor);
      }
      const resolved = await resolveUnitPrice(tx, principal.organizationId, { ...query, quantity });
      const quoted = quoteSaleUnitPrice({
        catalogUnitPrice: resolved.unitPrice,
        requestedUnitPrice: query.unitPrice,
        itemPercent: query.itemDiscountPercent,
        orderPercent: query.orderDiscountPercent,
        maxDiscountPercent: resolved.maxDiscountPercent,
        minimumPrice: resolved.minimumPrice,
        canOverrideDiscount: can(principal, 'pricing.discount.override'),
      });
      const product = await tx.query.products.findFirst({
        columns: { costPrice: true },
        where: and(eq(products.organizationId, principal.organizationId), eq(products.id, query.productId)),
      });
      const profit = quoteProfit(quoted.unitPrice, product?.costPrice ?? null, quantity);
      return {
        ...resolved,
        listUnitPrice: resolved.unitPrice,
        unitPrice: quoted.unitPrice.toNumber(),
        discountPercent: quoted.discountPercent.toNumber(),
        limited: quoted.limited,
        unitProfit: profit.unitProfit,
        lineProfit: profit.lineProfit,
        belowCost: profit.belowCost,
      };
    });
  }

  async create(principal: AuthenticatedUser, input: CreatePriceListRequest) {
    assertPrivilegedFieldChanges(principal, input, protectedPriceListFields, 'pricing.write');
    this.assertCanWrite(principal);
    return this.database.db.transaction(async (tx) => {
      if (input.isDefault) {
        await tx
          .update(priceLists)
          .set({ isDefault: false, updatedAt: new Date() })
          .where(
            and(
              eq(priceLists.organizationId, principal.organizationId),
              eq(priceLists.isDefault, true),
            ),
          );
      }
      const list = (
        await tx
          .insert(priceLists)
          .values({
            organizationId: principal.organizationId,
            code: input.code,
            name: input.name,
            kind: input.kind,
            validFrom: input.validFrom,
            validTo: input.validTo,
            isDefault: input.isDefault ?? false,
            maxDiscountPercent:
              input.maxDiscountPercent == null
                ? input.maxDiscountPercent
                : input.maxDiscountPercent.toFixed(4),
            markupPercent:
              input.markupPercent == null ? input.markupPercent : input.markupPercent.toFixed(2),
            status: input.status,
          })
          .returning()
      )[0]!;
      if (input.items?.length) {
        await this.replaceItems(tx, principal.organizationId, list.id, input.items);
      }
      await tx.insert(auditEvents).values(
        this.audit.event({
          organizationId: principal.organizationId,
          actorUserId: principal.userId,
          action: 'price_list.created',
          entityType: 'price_list',
          entityId: list.id,
        }),
      );
      const items = await this.loadItems(principal.organizationId, [list.id], tx);
      return serializePriceList(list, items);
    });
  }

  async update(principal: AuthenticatedUser, priceListId: string, input: UpdatePriceListRequest) {
    assertPrivilegedFieldChanges(principal, input, protectedPriceListFields, 'pricing.write');
    this.assertCanWrite(principal);
    return this.database.db.transaction(async (tx) => {
      const existing = await tx.query.priceLists.findFirst({
        where: and(
          eq(priceLists.organizationId, principal.organizationId),
          eq(priceLists.id, priceListId),
        ),
      });
      if (!existing) {
        throw new DomainError('Price list not found', HttpStatus.NOT_FOUND);
      }
      if (input.isDefault) {
        await tx
          .update(priceLists)
          .set({ isDefault: false, updatedAt: new Date() })
          .where(
            and(
              eq(priceLists.organizationId, principal.organizationId),
              eq(priceLists.isDefault, true),
              ne(priceLists.id, priceListId),
            ),
          );
      }
      const { items, maxDiscountPercent, markupPercent, ...fields } = input;
      const list = (
        await tx
          .update(priceLists)
          .set({
            ...fields,
            maxDiscountPercent:
              maxDiscountPercent === undefined
                ? undefined
                : maxDiscountPercent == null
                  ? null
                  : maxDiscountPercent.toFixed(4),
            markupPercent:
              markupPercent === undefined
                ? undefined
                : markupPercent == null
                  ? null
                  : markupPercent.toFixed(2),
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(priceLists.organizationId, principal.organizationId),
              eq(priceLists.id, priceListId),
            ),
          )
          .returning()
      )[0]!;
      if (items) {
        await this.replaceItems(tx, principal.organizationId, priceListId, items);
      }
      await tx.insert(auditEvents).values(
        this.audit.event({
          organizationId: principal.organizationId,
          actorUserId: principal.userId,
          action: 'price_list.updated',
          entityType: 'price_list',
          entityId: priceListId,
          payload: { changedFields: Object.keys(input).sort() },
        }),
      );
      const persistedItems = await this.loadItems(principal.organizationId, [priceListId], tx);
      return serializePriceList(list, persistedItems);
    });
  }

  async applyMarkup(
    principal: AuthenticatedUser,
    priceListId: string,
    input: ApplyPriceListMarkupRequest,
  ) {
    this.assertCanWrite(principal);
    return this.database.db.transaction(async (tx) => {
      const existing = await tx.query.priceLists.findFirst({
        where: and(
          eq(priceLists.organizationId, principal.organizationId),
          eq(priceLists.id, priceListId),
        ),
      });
      if (!existing) throw new DomainError('Price list not found', HttpStatus.NOT_FOUND);
      const markup =
        input.markupPercent ??
        (existing.markupPercent == null ? null : Number(existing.markupPercent));
      if (markup == null) {
        throw new DomainError('Price list markup is required', HttpStatus.CONFLICT);
      }
      if (input.markupPercent !== undefined) {
        await tx
          .update(priceLists)
          .set({ markupPercent: input.markupPercent.toFixed(2), updatedAt: new Date() })
          .where(
            and(
              eq(priceLists.organizationId, principal.organizationId),
              eq(priceLists.id, priceListId),
            ),
          );
      }
      const catalog = await tx
        .select({ id: products.id, costPrice: products.costPrice })
        .from(products)
        .where(
          and(
            eq(products.organizationId, principal.organizationId),
            eq(products.active, true),
            isNotNull(products.costPrice),
          ),
        );
      const values = catalog.map((product) => ({
        organizationId: principal.organizationId,
        priceListId,
        productId: product.id,
        price: priceFromMarkup(product.costPrice!, markup),
      }));
      for (let index = 0; index < values.length; index += 100) {
        const chunk = values.slice(index, index + 100);
        if (!chunk.length) continue;
        await tx
          .insert(priceListItems)
          .values(chunk)
          .onConflictDoUpdate({
            target: [
              priceListItems.organizationId,
              priceListItems.priceListId,
              priceListItems.productId,
            ],
            set: { price: sql`excluded.price`, updatedAt: new Date() },
          });
      }
      await tx.insert(auditEvents).values(
        this.audit.event({
          organizationId: principal.organizationId,
          actorUserId: principal.userId,
          action: 'price_list.markup_applied',
          entityType: 'price_list',
          entityId: priceListId,
          payload: { updated: values.length, markupPercent: markup },
        }),
      );
      const items = await this.loadItems(principal.organizationId, [priceListId], tx);
      const list = await tx.query.priceLists.findFirst({
        where: and(
          eq(priceLists.organizationId, principal.organizationId),
          eq(priceLists.id, priceListId),
        ),
      });
      return { ...serializePriceList(list!, items), updated: values.length };
    });
  }

  private assertCanWrite(principal: AuthenticatedUser): void {
    assertPermission(principal, 'pricing.write');
  }

  private async replaceItems(
    tx: Parameters<Parameters<DatabaseService['db']['transaction']>[0]>[0],
    organizationId: string,
    priceListId: string,
    items: Array<{ productId: string; price: number }>,
  ): Promise<void> {
    const productIds = items.map((item) => item.productId);
    const selected = await tx
      .select({ id: products.id })
      .from(products)
      .where(
        and(
          eq(products.organizationId, organizationId),
          eq(products.active, true),
          inArray(products.id, productIds),
        ),
      );
    if (selected.length !== productIds.length) {
      throw new DomainError('One or more products were not found', HttpStatus.NOT_FOUND);
    }
    await tx
      .delete(priceListItems)
      .where(
        and(
          eq(priceListItems.organizationId, organizationId),
          eq(priceListItems.priceListId, priceListId),
        ),
      );
    if (!items.length) return;
    await tx.insert(priceListItems).values(
      items.map((item) => ({
        organizationId,
        priceListId,
        productId: item.productId,
        price: databaseDecimal(item.price, 'price'),
      })),
    );
  }

  private async loadItems(
    organizationId: string,
    priceListIds: string[],
    db: Pick<DatabaseService['db'], 'select'> = this.database.db,
  ) {
    if (!priceListIds.length) return [];
    return db
      .select({
        ...getTableColumns(priceListItems),
        productName: products.name,
        sku: products.sku,
      })
      .from(priceListItems)
      .innerJoin(
        products,
        and(
          eq(products.organizationId, priceListItems.organizationId),
          eq(products.id, priceListItems.productId),
        ),
      )
      .where(
        and(
          eq(priceListItems.organizationId, organizationId),
          inArray(priceListItems.priceListId, priceListIds),
        ),
      )
      .orderBy(products.name);
  }
}

@Controller('pricing')
export class PricingController {
  constructor(private readonly pricing: PricingService) {}

  @Get('resolve')
  resolve(
    @CurrentTenant() principal: AuthenticatedUser,
    @Query(new ZodValidationPipe(resolvePriceQuerySchema)) query: ResolvePriceQuery,
  ) {
    return this.pricing.resolve(principal, query);
  }

  @Get('lists')
  list(@CurrentTenant() principal: AuthenticatedUser) {
    return this.pricing.list(principal.organizationId);
  }

  @Get('lists/:id')
  detail(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
  ) {
    return this.pricing.detail(principal.organizationId, id);
  }

  @Post('lists')
  create(
    @CurrentTenant() principal: AuthenticatedUser,
    @Body(new ZodValidationPipe(createPriceListRequestSchema)) input: CreatePriceListRequest,
  ) {
    return this.pricing.create(principal, input);
  }

  @Post('lists/:id/apply-markup')
  applyMarkup(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Body(new ZodValidationPipe(applyPriceListMarkupRequestSchema))
    input: ApplyPriceListMarkupRequest,
  ) {
    return this.pricing.applyMarkup(principal, id, input);
  }

  @Patch('lists/:id')
  update(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Body(new ZodValidationPipe(updatePriceListRequestSchema)) input: UpdatePriceListRequest,
  ) {
    return this.pricing.update(principal, id, input);
  }
}

@Module({
  imports: [AuditModule],
  controllers: [PricingController, PriceBreaksController, SalePreviewController],
  providers: [PricingService],
  exports: [PricingService],
})
export class PricingModule {}
