import {
  Body,
  Controller,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import {
  CreateProductRequest,
  createProductRequestSchema,
  UpdateProductRequest,
  updateProductRequestSchema,
  uuidSchema,
} from '@kommex/contracts';
import { and, desc, eq } from 'drizzle-orm';
import { AuditModule, AuditService } from '../audit/audit.module';
import { DomainError, ZodValidationPipe } from '../common/http';
import { DatabaseService } from '../database/database.service';
import { auditEvents, products } from '../database/schema';
import { assertPrivilegedFieldChanges, AuthenticatedUser } from '../identity/identity.module';
import {
  computeSuggestedMinimum,
  loadSalesVelocity,
  resolveEffectiveMinimum,
  resolveMinimumStockMode,
  SALES_LOOKBACK_DAYS,
} from '../inventory/replenishment';
import { CurrentTenant } from '../tenants/tenants.module';

const protectedProductFields = [
  'costPrice',
  'minimumPrice',
  'wholesalePrice',
  'maxDiscountPercent',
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
            price: input.price.toFixed(4),
            minimumPrice: toDatabaseDecimal(input.minimumPrice),
            wholesalePrice: toDatabaseDecimal(input.wholesalePrice),
            maxDiscountPercent: toDatabaseDecimal(input.maxDiscountPercent),
            minimumStock: toDatabaseDecimal(input.minimumStock),
            maximumStock: toDatabaseDecimal(input.maximumStock),
            taxRate: toDatabaseDecimal(input.taxRate),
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
            price: input.price === undefined ? undefined : input.price.toFixed(4),
            minimumPrice: toDatabaseDecimal(input.minimumPrice),
            wholesalePrice: toDatabaseDecimal(input.wholesalePrice),
            maxDiscountPercent: toDatabaseDecimal(input.maxDiscountPercent),
            minimumStock: toDatabaseDecimal(input.minimumStock),
            maximumStock: toDatabaseDecimal(input.maximumStock),
            taxRate: toDatabaseDecimal(input.taxRate),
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
}

@Controller('products')
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Get()
  list(@CurrentTenant() principal: AuthenticatedUser) {
    return this.catalog.list(principal.organizationId);
  }

  @Get(':id')
  detail(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) productId: string,
  ) {
    return this.catalog.detail(principal.organizationId, productId);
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
  controllers: [CatalogController],
  providers: [CatalogService],
})
export class CatalogModule {}
