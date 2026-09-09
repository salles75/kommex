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
  CreatePriceListRequest,
  createPriceListRequestSchema,
  ResolvePriceQuery,
  resolvePriceQuerySchema,
  UpdatePriceListRequest,
  updatePriceListRequestSchema,
  uuidSchema,
} from '@kommex/contracts';
import { and, desc, eq, getTableColumns, inArray, ne } from 'drizzle-orm';
import { AuditModule, AuditService } from '../audit/audit.module';
import { DomainError, ZodValidationPipe } from '../common/http';
import { databaseDecimal } from '../common/numeric';
import { DatabaseService } from '../database/database.service';
import { auditEvents, priceListItems, priceLists, products } from '../database/schema';
import {
  assertPermission,
  assertPrivilegedFieldChanges,
  AuthenticatedUser,
} from '../identity/identity.module';
import { resolveUnitPrice } from './price-resolve';
import { CurrentTenant } from '../tenants/tenants.module';

const protectedPriceListFields = [
  'code',
  'kind',
  'isDefault',
  'maxDiscountPercent',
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

  async resolve(organizationId: string, query: ResolvePriceQuery) {
    return this.database.db.transaction((tx) => resolveUnitPrice(tx, organizationId, query));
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
      const { items, maxDiscountPercent, ...fields } = input;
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
    return this.pricing.resolve(principal.organizationId, query);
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
  controllers: [PricingController],
  providers: [PricingService],
  exports: [PricingService],
})
export class PricingModule {}
