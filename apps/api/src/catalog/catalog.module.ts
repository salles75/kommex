import {
  Body,
  Controller,
  Get,
  Injectable,
  Module,
  HttpStatus,
  NotFoundException,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import {
  CreateProductRequest,
  createProductRequestSchema,
  ImportProductsRequest,
  importProductsRequestSchema,
  UpdateProductRequest,
  updateProductRequestSchema,
  uuidSchema,
} from '@kommex/contracts';
import { and, desc, eq, isNotNull, or } from 'drizzle-orm';
import { AuditModule, AuditService } from '../audit/audit.module';
import { DomainError, ZodValidationPipe } from '../common/http';
import { toDecimal } from '../common/numeric';
import { DatabaseService } from '../database/database.service';
import { auditEvents, products } from '../database/schema';
import { assertPermission, assertPrivilegedFieldChanges, AuthenticatedUser } from '../identity/identity.module';
import {
  computeSuggestedMinimum,
  loadSalesVelocity,
  resolveEffectiveMinimum,
  resolveMinimumStockMode,
  SALES_LOOKBACK_DAYS,
} from '../inventory/replenishment';
import { priceFromMarkup } from '../pricing/markup';
import { CurrentTenant } from '../tenants/tenants.module';
import { ProductDeleteController, DeleteProductService } from './delete-product';
import { ProductPackagesController } from './packages.controller';
import { buildProductTemplate, readProductImport } from './product-import';

const protectedProductFields = [
  'costPrice',
  'minimumPrice',
  'wholesalePrice',
  'maxDiscountPercent',
  'markupPercent',
  'wholesaleMarkupPercent',
  'trackStock',
  'minimumStockMode',
  'coverageDays',
  'minimumStock',
  'maximumStock',
  'storageType',
  'preferredLocationId',
  'ncm',
  'cest',
  'originCode',
  'taxRate',
  'cfopInternal',
  'cfopInterstate',
  'icmsCst',
  'icmsCsosn',
  'pisCst',
  'cofinsCst',
  'icmsRate',
  'pisRate',
  'cofinsRate',
  'ibsCbsCst',
  'cClassTrib',
  'status',
  'active',
] as const;

type ProductRow = typeof products.$inferSelect;

function resolveProductSku(input: { sku?: string; code?: string }): string | undefined {
  const sku = input.sku?.trim() || input.code?.trim();
  return sku || undefined;
}

function serializeProduct(row: ProductRow, quantitySold = 0) {
  const { organizationId: _organizationId, preferredStorageType, ...product } = row;
  const suggestedMinimumStock = computeSuggestedMinimum({
    quantitySold,
    coverageDays: product.coverageDays,
  });
  const { effective, source } = resolveEffectiveMinimum({
    trackStock: product.trackStock,
    kind: product.kind,
    mode: product.minimumStockMode,
    manualMinimum: product.minimumStock === null ? null : Number(product.minimumStock),
    suggestedMinimum: suggestedMinimumStock,
  });
  return {
    ...product,
    sku: product.sku,
    code: product.sku,
    costPrice: product.costPrice === null ? null : Number(product.costPrice),
    price: Number(product.price),
    minimumPrice: product.minimumPrice === null ? null : Number(product.minimumPrice),
    wholesalePrice: product.wholesalePrice === null ? null : Number(product.wholesalePrice),
    maxDiscountPercent:
      product.maxDiscountPercent === null ? null : Number(product.maxDiscountPercent),
    markupPercent: product.markupPercent === null ? null : Number(product.markupPercent),
    wholesaleMarkupPercent:
      product.wholesaleMarkupPercent === null ? null : Number(product.wholesaleMarkupPercent),
    minimumStock: product.minimumStock === null ? null : Number(product.minimumStock),
    maximumStock: product.maximumStock === null ? null : Number(product.maximumStock),
    coverageDays: product.coverageDays,
    storageType: preferredStorageType,
    suggestedMinimumStock,
    effectiveMinimumStock: effective,
    averageDailySales: quantitySold / SALES_LOOKBACK_DAYS,
    salesLookbackDays: SALES_LOOKBACK_DAYS,
    minimumStockSource: source,
    taxRate: product.taxRate === null ? null : Number(product.taxRate),
    icmsRate: product.icmsRate === null ? null : Number(product.icmsRate),
    pisRate: product.pisRate === null ? null : Number(product.pisRate),
    cofinsRate: product.cofinsRate === null ? null : Number(product.cofinsRate),
    grossWeight: product.grossWeight === null ? null : Number(product.grossWeight),
    netWeight: product.netWeight === null ? null : Number(product.netWeight),
    dimensionsLength: product.dimensionsLength === null ? null : Number(product.dimensionsLength),
    dimensionsWidth: product.dimensionsWidth === null ? null : Number(product.dimensionsWidth),
    dimensionsHeight: product.dimensionsHeight === null ? null : Number(product.dimensionsHeight),
    createdAt: product.createdAt.toISOString(),
    updatedAt: product.updatedAt.toISOString(),
  };
}

function toDatabaseDecimal(value: number | null | undefined): string | null | undefined {
  return value == null ? value : value.toFixed(4);
}

function percentColumn(value: number | null | undefined): string | null | undefined {
  return value == null ? value : value.toFixed(2);
}

function storedNumber(value: string | null | undefined): number | null {
  return value == null ? null : Number(value);
}

function retailPrice(
  cost: number | null | undefined,
  markup: number | null | undefined,
  fallback: string | undefined,
  minimum: number | null | undefined,
): string | undefined {
  const price = markup != null && cost != null ? priceFromMarkup(cost, markup) : fallback;
  if (price != null && minimum != null && toDecimal(price).lessThan(minimum)) {
    throw new DomainError('Markup price is below the minimum price', HttpStatus.CONFLICT);
  }
  return price;
}

function wholesalePrice(
  cost: number | null | undefined,
  markup: number | null | undefined,
  fallback: string | null | undefined,
): string | null | undefined {
  if (markup != null && cost != null) return priceFromMarkup(cost, markup);
  return fallback;
}

function validateProductState(existing: ProductRow, input: UpdateProductRequest): void {
  const price = input.price ?? Number(existing.price);
  const minimumPrice =
    input.minimumPrice === undefined
      ? existing.minimumPrice === null
        ? null
        : Number(existing.minimumPrice)
      : input.minimumPrice;
  const minimumStock =
    input.minimumStock === undefined
      ? existing.minimumStock === null
        ? null
        : Number(existing.minimumStock)
      : input.minimumStock;
  const maximumStock =
    input.maximumStock === undefined
      ? existing.maximumStock === null
        ? null
        : Number(existing.maximumStock)
      : input.maximumStock;
  const grossWeight =
    input.grossWeight === undefined
      ? existing.grossWeight === null
        ? null
        : Number(existing.grossWeight)
      : input.grossWeight;
  const netWeight =
    input.netWeight === undefined
      ? existing.netWeight === null
        ? null
        : Number(existing.netWeight)
      : input.netWeight;

  if (minimumPrice !== null && minimumPrice > price) {
    throw new DomainError('minimumPrice must be less than or equal to price');
  }
  if (minimumStock !== null && maximumStock !== null && minimumStock > maximumStock) {
    throw new DomainError('maximumStock must be greater than or equal to minimumStock');
  }
  if (grossWeight !== null && netWeight !== null && netWeight > grossWeight) {
    throw new DomainError('netWeight must be less than or equal to grossWeight');
  }
}

@Injectable()
export class CatalogService {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  async list(organizationId: string) {
    const rows = await this.database.db
      .select()
      .from(products)
      .where(eq(products.organizationId, organizationId))
      .orderBy(desc(products.createdAt));
    const velocity = await loadSalesVelocity(
      this.database.db,
      organizationId,
      rows.map((row) => row.id),
    );
    return rows.map((row) => serializeProduct(row, velocity.get(row.id) ?? 0));
  }

  async detail(organizationId: string, productId: string) {
    const product = (
      await this.database.db
        .select()
        .from(products)
        .where(and(eq(products.organizationId, organizationId), eq(products.id, productId)))
        .limit(1)
    )[0];
    if (!product) {
      throw new NotFoundException('Product not found');
    }
    const velocity = await loadSalesVelocity(this.database.db, organizationId, [product.id]);
    return serializeProduct(product, velocity.get(product.id) ?? 0);
  }

  async create(principal: AuthenticatedUser, input: CreateProductRequest) {
    assertPrivilegedFieldChanges(
      principal,
      input,
      protectedProductFields,
      'catalog.privileged_fields',
    );
    const active = input.active ?? (input.status === undefined || input.status === 'ACTIVE');
    const status = input.status ?? (active ? 'ACTIVE' : 'INACTIVE');
    const sku = resolveProductSku(input);
    const minimumStockMode = resolveMinimumStockMode(input);
    const { code: _code, sku: _inputSku, storageType, ...rest } = input;
    return this.database.db.transaction(async (tx) => {
      const product = (
        await tx
          .insert(products)
          .values({
            organizationId: principal.organizationId,
            ...rest,
            ...(sku ? { sku } : {}),
            preferredStorageType: storageType,
            minimumStockMode,
            costPrice: toDatabaseDecimal(input.costPrice),
            price:
              retailPrice(input.costPrice, input.markupPercent, input.price.toFixed(4), input.minimumPrice) ??
              input.price.toFixed(4),
            minimumPrice: toDatabaseDecimal(input.minimumPrice),
            wholesalePrice: wholesalePrice(
              input.costPrice,
              input.wholesaleMarkupPercent,
              toDatabaseDecimal(input.wholesalePrice),
            ),
            maxDiscountPercent: toDatabaseDecimal(input.maxDiscountPercent),
            markupPercent: percentColumn(input.markupPercent),
            wholesaleMarkupPercent: percentColumn(input.wholesaleMarkupPercent),
            minimumStock: toDatabaseDecimal(input.minimumStock),
            maximumStock: toDatabaseDecimal(input.maximumStock),
            taxRate: toDatabaseDecimal(input.taxRate),
            icmsRate: toDatabaseDecimal(input.icmsRate),
            pisRate: toDatabaseDecimal(input.pisRate),
            cofinsRate: toDatabaseDecimal(input.cofinsRate),
            grossWeight: toDatabaseDecimal(input.grossWeight),
            netWeight: toDatabaseDecimal(input.netWeight),
            dimensionsLength: toDatabaseDecimal(input.dimensionsLength),
            dimensionsWidth: toDatabaseDecimal(input.dimensionsWidth),
            dimensionsHeight: toDatabaseDecimal(input.dimensionsHeight),
            status,
            active,
          })
          .returning()
      )[0]!;
      await tx.insert(auditEvents).values(
        this.audit.event({
          organizationId: principal.organizationId,
          actorUserId: principal.userId,
          action: 'product.created',
          entityType: 'product',
          entityId: product.id,
        }),
      );
      return serializeProduct(product);
    });
  }

  async update(principal: AuthenticatedUser, productId: string, input: UpdateProductRequest) {
    assertPrivilegedFieldChanges(
      principal,
      input,
      protectedProductFields,
      'catalog.privileged_fields',
    );
    return this.database.db.transaction(async (tx) => {
      const existing = (
        await tx
          .select()
          .from(products)
          .where(
            and(eq(products.organizationId, principal.organizationId), eq(products.id, productId)),
          )
          .limit(1)
      )[0];
      if (!existing) {
        throw new NotFoundException('Product not found');
      }
      validateProductState(existing, input);

      const status =
        input.status ??
        (input.active === undefined ? undefined : input.active ? 'ACTIVE' : 'INACTIVE');
      const active =
        input.active ?? (input.status === undefined ? undefined : input.status === 'ACTIVE');
      const sku = resolveProductSku(input);
      const { code: _code, sku: _inputSku, storageType, ...rest } = input;
      const nextCost = input.costPrice !== undefined ? input.costPrice : storedNumber(existing.costPrice);
      const nextMarkup = input.markupPercent !== undefined ? input.markupPercent : storedNumber(existing.markupPercent);
      const nextWholesaleMarkup =
        input.wholesaleMarkupPercent !== undefined
          ? input.wholesaleMarkupPercent
          : storedNumber(existing.wholesaleMarkupPercent);
      const nextMinimum =
        input.minimumPrice !== undefined ? input.minimumPrice : storedNumber(existing.minimumPrice);
      const repriceRetail = input.markupPercent !== undefined || input.costPrice !== undefined;
      const repriceWholesale = input.wholesaleMarkupPercent !== undefined || input.costPrice !== undefined;
      const product = (
        await tx
          .update(products)
          .set({
            ...rest,
            ...(sku ? { sku } : {}),
            preferredStorageType: storageType,
            minimumStockMode: resolveMinimumStockMode({
              ...input,
              existingMode: existing.minimumStockMode,
            }),
            costPrice: toDatabaseDecimal(input.costPrice),
            price: repriceRetail
              ? retailPrice(
                  nextCost,
                  nextMarkup,
                  input.price === undefined ? undefined : input.price.toFixed(4),
                  nextMinimum,
                )
              : input.price === undefined
                ? undefined
                : input.price.toFixed(4),
            minimumPrice: toDatabaseDecimal(input.minimumPrice),
            wholesalePrice: repriceWholesale
              ? wholesalePrice(
                  nextCost,
                  nextWholesaleMarkup,
                  toDatabaseDecimal(input.wholesalePrice),
                )
              : toDatabaseDecimal(input.wholesalePrice),
            maxDiscountPercent: toDatabaseDecimal(input.maxDiscountPercent),
            markupPercent: percentColumn(input.markupPercent),
            wholesaleMarkupPercent: percentColumn(input.wholesaleMarkupPercent),
            minimumStock: toDatabaseDecimal(input.minimumStock),
            maximumStock: toDatabaseDecimal(input.maximumStock),
            taxRate: toDatabaseDecimal(input.taxRate),
            icmsRate: toDatabaseDecimal(input.icmsRate),
            pisRate: toDatabaseDecimal(input.pisRate),
            cofinsRate: toDatabaseDecimal(input.cofinsRate),
            grossWeight: toDatabaseDecimal(input.grossWeight),
            netWeight: toDatabaseDecimal(input.netWeight),
            dimensionsLength: toDatabaseDecimal(input.dimensionsLength),
            dimensionsWidth: toDatabaseDecimal(input.dimensionsWidth),
            dimensionsHeight: toDatabaseDecimal(input.dimensionsHeight),
            status,
            active,
            updatedAt: new Date(),
          })
          .where(
            and(eq(products.organizationId, principal.organizationId), eq(products.id, productId)),
          )
          .returning()
      )[0]!;
      await tx.insert(auditEvents).values(
        this.audit.event({
          organizationId: principal.organizationId,
          actorUserId: principal.userId,
          action: 'product.updated',
          entityType: 'product',
          entityId: product.id,
          payload: { changedFields: Object.keys(input).sort() },
        }),
      );
      const velocity = await loadSalesVelocity(tx, principal.organizationId, [product.id]);
      return serializeProduct(product, velocity.get(product.id) ?? 0);
    });
  }

  async reprice(principal: AuthenticatedUser) {
    assertPermission(principal, 'catalog.privileged_fields');
    return this.database.db.transaction(async (tx) => {
      const rows = await tx
        .select()
        .from(products)
        .where(
          and(
            eq(products.organizationId, principal.organizationId),
            isNotNull(products.costPrice),
            or(isNotNull(products.markupPercent), isNotNull(products.wholesaleMarkupPercent)),
          ),
        );
      let updated = 0;
      let skipped = 0;
      for (const row of rows) {
        const cost = storedNumber(row.costPrice);
        if (cost == null) continue;
        const price = row.markupPercent == null ? null : priceFromMarkup(cost, row.markupPercent);
        if (price != null && storedNumber(row.minimumPrice) != null && toDecimal(price).lessThan(storedNumber(row.minimumPrice)!)) {
          skipped += 1;
          continue;
        }
        await tx
          .update(products)
          .set({
            ...(price ? { price } : {}),
            ...(row.wholesaleMarkupPercent == null
              ? {}
              : { wholesalePrice: priceFromMarkup(cost, row.wholesaleMarkupPercent) }),
            updatedAt: new Date(),
          })
          .where(and(eq(products.organizationId, principal.organizationId), eq(products.id, row.id)));
        updated += 1;
      }
      await tx.insert(auditEvents).values(
        this.audit.event({
          organizationId: principal.organizationId,
          actorUserId: principal.userId,
          action: 'product.repriced',
          entityType: 'product',
          entityId: principal.organizationId,
          payload: { updated, skipped },
        }),
      );
      return { updated, skipped };
    });
  }

  async importProducts(principal: AuthenticatedUser, input: ImportProductsRequest) {
    const content = Buffer.from(input.contentBase64, 'base64');
    if (content.length === 0) {
      throw new DomainError('A planilha está vazia.', HttpStatus.BAD_REQUEST);
    }
    const rows = await readProductImport(content);
    return this.database.db.transaction(async (tx) => {
      for (const row of rows) {
        await tx.insert(products).values({
          organizationId: principal.organizationId,
          name: row.name,
          kind: row.kind,
          status: row.status,
          active: row.status === 'ACTIVE',
          category: row.category,
          unit: row.unit,
          price: row.price,
          costPrice: row.costPrice,
          barcode: row.barcode,
          trackStock: row.kind === 'PRODUCT',
        });
      }
      await tx.insert(auditEvents).values(
        this.audit.event({
          organizationId: principal.organizationId,
          actorUserId: principal.userId,
          action: 'product.imported',
          entityType: 'product',
          entityId: principal.organizationId,
          payload: { created: rows.length },
        }),
      );
      return { created: rows.length };
    });
  }
}

@Controller('products')
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Get()
  list(@CurrentTenant() principal: AuthenticatedUser) {
    return this.catalog.list(principal.organizationId);
  }

  @Get('import-template')
  importTemplate(@CurrentTenant() _principal: AuthenticatedUser) {
    return buildProductTemplate();
  }

  @Post('import')
  importProducts(
    @CurrentTenant() principal: AuthenticatedUser,
    @Body(new ZodValidationPipe(importProductsRequestSchema)) input: ImportProductsRequest,
  ) {
    return this.catalog.importProducts(principal, input);
  }

  @Get(':id')
  detail(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) productId: string,
  ) {
    return this.catalog.detail(principal.organizationId, productId);
  }

  @Post('reprice')
  reprice(@CurrentTenant() principal: AuthenticatedUser) {
    return this.catalog.reprice(principal);
  }

  @Post()
  create(
    @CurrentTenant() principal: AuthenticatedUser,
    @Body(new ZodValidationPipe(createProductRequestSchema)) input: CreateProductRequest,
  ) {
    return this.catalog.create(principal, input);
  }

  @Patch(':id')
  update(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) productId: string,
    @Body(new ZodValidationPipe(updateProductRequestSchema)) input: UpdateProductRequest,
  ) {
    return this.catalog.update(principal, productId, input);
  }
}

@Module({
  imports: [AuditModule],
  controllers: [CatalogController, ProductPackagesController, ProductDeleteController],
  providers: [CatalogService, DeleteProductService],
})
export class CatalogModule {}
