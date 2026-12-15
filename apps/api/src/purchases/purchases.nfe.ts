import { createHash } from 'node:crypto';
import { Body, Controller, HttpStatus, Injectable, Post } from '@nestjs/common';
import {
  ImportNfeRequest,
  importNfeRequestSchema,
  PreviewNfeRequest,
  previewNfeRequestSchema,
} from '@kommex/contracts';
import { and, eq, or, sql } from 'drizzle-orm';
import { AuditService } from '../audit/audit.module';
import { DomainError, ZodValidationPipe } from '../common/http';
import { DatabaseService } from '../database/database.service';
import { auditEvents, products, purchaseOrders, suppliers } from '../database/schema';
import { AuthenticatedUser } from '../identity/identity.module';
import { assertPermission } from '../identity/permissions';
import { CurrentTenant } from '../tenants/tenants.module';
import { unitDecimal } from '../common/numeric';
import { onlyDigits, parseNfeXml, type ParsedNfeItem } from './nfe-parser';
import { PurchasesService } from './purchases.service';

function assertCanImportNfe(principal: AuthenticatedUser): void {
  assertPermission(principal, 'purchases.nfe.import');
}

type MatchedProduct = {
  id: string;
  name: string;
  sku: string;
  barcode: string | null;
};

@Injectable()
export class NfeService {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
    private readonly purchases: PurchasesService,
  ) {}

  async preview(principal: AuthenticatedUser, xml: string) {
    const parsed = parseNfeXml(xml);
    const supplier = await this.matchSupplier(principal.organizationId, parsed.supplierDocument);
    const catalog = await this.loadProductCandidates(principal.organizationId, parsed.items);
    const existing = await this.findImported(principal.organizationId, parsed.accessKey);
    const items = parsed.items.map((item) => {
      const match = this.matchProduct(item, catalog);
      return {
        itemNumber: item.itemNumber,
        sku: item.sku,
        barcode: item.barcode,
        name: item.name,
        ncm: item.ncm,
        unit: item.unit,
        quantity: item.quantity,
        unitCost: item.unitCost,
        lineTotal: item.lineTotal,
        match: match?.kind ?? 'NONE',
        productId: match?.product.id ?? null,
        productName: match?.product.name ?? null,
      };
    });
    return {
      accessKey: parsed.accessKey,
      number: parsed.number,
      series: parsed.series,
      issuedAt: parsed.issuedAt,
      supplier: {
        document: parsed.supplierDocument,
        name: parsed.supplierName,
        stateRegistration: parsed.supplierStateRegistration,
        matched: Boolean(supplier),
        supplierId: supplier?.id ?? null,
        supplierName: supplier?.name ?? null,
      },
      alreadyImported: Boolean(existing),
      existingPurchaseOrderId: existing?.id ?? null,
      items,
      unmatchedCount: items.filter((item) => !item.productId).length,
    };
  }

  async import(principal: AuthenticatedUser, input: ImportNfeRequest) {
    assertCanImportNfe(principal);
    const parsed = parseNfeXml(input.xml);
    const xmlHash = createHash('sha256').update(input.xml.trim()).digest('hex');
    const createMissingSupplier = input.createMissingSupplier ?? true;
    const createMissingProducts = input.createMissingProducts ?? true;
    const updateExistingBySku = input.updateExistingBySku ?? false;
    if (updateExistingBySku) {
      assertPermission(principal, 'purchases.status');
    }
    const itemOverrides = new Map((input.items ?? []).map((item) => [item.itemNumber, item]));

    const existing = await this.findImported(principal.organizationId, parsed.accessKey);
    if (existing) {
      if (existing.idempotencyKey === input.idempotencyKey) {
        return this.finishImported(principal, existing.id, updateExistingBySku, true);
      }
      throw new DomainError('This NF-e was already imported', HttpStatus.CONFLICT);
    }

    let supplier = await this.matchSupplier(principal.organizationId, parsed.supplierDocument);
    if (!supplier) {
      if (!createMissingSupplier) {
        throw new DomainError('Supplier was not found for this NF-e CNPJ', HttpStatus.NOT_FOUND);
      }
      supplier = await this.createSupplier(principal, parsed);
    }

    const catalog = await this.loadProductCandidates(principal.organizationId, parsed.items);
    const lines: Array<{ productId: string; quantity: number; unitCost: number }> = [];
    for (const item of parsed.items) {
      const override = itemOverrides.get(item.itemNumber);
      const match = override?.productId ? null : this.matchProduct(item, catalog);
      let productId = override?.productId ?? match?.product.id;
      if (updateExistingBySku && match?.kind === 'SKU' && productId) {
        await this.updateProductFromNfe(principal, productId, item);
      }
      if (!productId && (override?.createProduct || (createMissingProducts && !override))) {
        const created = await this.createProduct(principal, item);
        catalog.push(created);
        productId = created.id;
      }
      if (!productId) {
        throw new DomainError(
          `NF-e item ${item.itemNumber} (${item.sku}) was not matched to a product`,
        );
      }
      lines.push({ productId, quantity: item.quantity, unitCost: item.unitCost });
    }

    const unique = new Map<string, { productId: string; quantity: number; unitCost: number }>();
    for (const line of lines) {
      const current = unique.get(line.productId);
      if (current) {
        const nextQuantity = current.quantity + line.quantity;
        const nextCost =
          (current.unitCost * current.quantity + line.unitCost * line.quantity) / nextQuantity;
        unique.set(line.productId, {
          productId: line.productId,
          quantity: nextQuantity,
          unitCost: Number(nextCost.toFixed(4)),
        });
      } else {
        unique.set(line.productId, line);
      }
    }

    const created = await this.purchases.create(
      principal,
      {
        supplierId: supplier.id,
        warehouseId: input.warehouseId,
        idempotencyKey: input.idempotencyKey,
        notes: `NF-e ${parsed.number}/${parsed.series} — chave ${parsed.accessKey}`,
        items: [...unique.values()],
      },
      {
        nfeAccessKey: parsed.accessKey,
        nfeNumber: parsed.number.slice(0, 20),
        nfeSeries: parsed.series.slice(0, 10),
        nfeIssuedAt: parsed.issuedAt ? new Date(parsed.issuedAt) : null,
        nfeXmlSha256: xmlHash,
      },
    );
    return this.finishImported(principal, created.id, updateExistingBySku, false);
  }

  private async finishImported(
    principal: AuthenticatedUser,
    orderId: string,
    updateExistingBySku: boolean,
    replay: boolean,
  ) {
    const current = await this.purchases.detail(principal.organizationId, orderId);
    if (!updateExistingBySku) {
      return { ...current, idempotent: replay };
    }
    if (current.status === 'DRAFT') {
      await this.purchases.approve(principal, orderId);
    }
    if (current.status === 'DRAFT' || current.status === 'APPROVED') {
      return this.purchases.receive(principal, orderId);
    }
    return { ...current, idempotent: replay };
  }

  private async findImported(organizationId: string, accessKey: string) {
    return this.database.db.query.purchaseOrders.findFirst({
      columns: { id: true, idempotencyKey: true },
      where: and(
        eq(purchaseOrders.organizationId, organizationId),
        eq(purchaseOrders.nfeAccessKey, accessKey),
      ),
    });
  }

  private async matchSupplier(organizationId: string, document: string) {
    return (
      await this.database.db
        .select({ id: suppliers.id, name: suppliers.name })
        .from(suppliers)
        .where(
          and(
            eq(suppliers.organizationId, organizationId),
            sql`regexp_replace(coalesce(${suppliers.document}, ''), '[^0-9]', '', 'g') = ${document}`,
          ),
        )
        .limit(1)
    )[0];
  }

  private async loadProductCandidates(organizationId: string, items: ParsedNfeItem[]) {
    const filters = [
      ...items.map((item) => sql`lower(${products.sku}) = ${item.sku.toLowerCase()}`),
      ...items
        .filter((item) => item.barcode)
        .map(
          (item) =>
            sql`regexp_replace(coalesce(${products.barcode}, ''), '[^0-9]', '', 'g') = ${item.barcode}`,
        ),
    ];
    if (!filters.length) {
      return [];
    }
    return this.database.db
      .select({
        id: products.id,
        name: products.name,
        sku: products.sku,
        barcode: products.barcode,
      })
      .from(products)
      .where(and(eq(products.organizationId, organizationId), or(...filters)));
  }

  private matchProduct(
    item: ParsedNfeItem,
    catalog: MatchedProduct[],
  ): { kind: 'SKU' | 'BARCODE'; product: MatchedProduct } | null {
    const bySku = catalog.find((product) => product.sku.toLowerCase() === item.sku.toLowerCase());
    if (bySku) {
      return { kind: 'SKU', product: bySku };
    }
    if (item.barcode) {
      const byBarcode = catalog.find(
        (product) => product.barcode && onlyDigits(product.barcode) === item.barcode,
      );
      if (byBarcode) {
        return { kind: 'BARCODE', product: byBarcode };
      }
    }
    return null;
  }

  private async updateProductFromNfe(
    principal: AuthenticatedUser,
    productId: string,
    item: ParsedNfeItem,
  ) {
    const name = item.name.trim().slice(0, 160);
    await this.database.db
      .update(products)
      .set({
        ...(name ? { name } : {}),
        unit: item.unit,
        ...(item.ncm ? { ncm: item.ncm } : {}),
        ...(item.barcode ? { barcode: item.barcode.slice(0, 80) } : {}),
        costPrice: unitDecimal(item.unitCost).toFixed(4),
        updatedAt: new Date(),
      })
      .where(and(eq(products.organizationId, principal.organizationId), eq(products.id, productId)));
    await this.database.db.insert(auditEvents).values(
      this.audit.event({
        organizationId: principal.organizationId,
        actorUserId: principal.userId,
        action: 'product.updated',
        entityType: 'product',
        entityId: productId,
        payload: { source: 'nfe', sku: item.sku },
      }),
    );
  }

  private async createSupplier(
    principal: AuthenticatedUser,
    parsed: {
      supplierDocument: string;
      supplierName: string;
      supplierStateRegistration: string | null;
    },
  ) {
    const supplier = (
      await this.database.db
        .insert(suppliers)
        .values({
          organizationId: principal.organizationId,
          kind: 'COMPANY',
          name: parsed.supplierName,
          document: parsed.supplierDocument,
          stateRegistration: parsed.supplierStateRegistration,
          taxPayerType: 'CONTRIBUTOR',
          status: 'ACTIVE',
        })
        .returning({ id: suppliers.id, name: suppliers.name })
    )[0]!;
    await this.database.db.insert(auditEvents).values(
      this.audit.event({
        organizationId: principal.organizationId,
        actorUserId: principal.userId,
        action: 'supplier.created',
        entityType: 'supplier',
        entityId: supplier.id,
        payload: { source: 'nfe' },
      }),
    );
    return supplier;
  }

  private async createProduct(principal: AuthenticatedUser, item: ParsedNfeItem) {
    const product = (
      await this.database.db
        .insert(products)
        .values({
          organizationId: principal.organizationId,
          sku: item.sku,
          barcode: item.barcode,
          name: item.name,
          unit: item.unit,
          ncm: item.ncm,
          costPrice: item.unitCost.toFixed(4),
          price: item.unitCost.toFixed(4),
          kind: 'PRODUCT',
          trackStock: true,
          minimumStockMode: 'AUTOMATIC',
          status: 'ACTIVE',
          active: true,
        })
        .returning({
          id: products.id,
          name: products.name,
          sku: products.sku,
          barcode: products.barcode,
        })
    )[0]!;
    await this.database.db.insert(auditEvents).values(
      this.audit.event({
        organizationId: principal.organizationId,
        actorUserId: principal.userId,
        action: 'product.created',
        entityType: 'product',
        entityId: product.id,
        payload: { source: 'nfe' },
      }),
    );
    return product;
  }
}

@Controller('purchases/nfe')
export class NfeController {
  constructor(private readonly nfe: NfeService) {}

  @Post('preview')
  preview(
    @CurrentTenant() principal: AuthenticatedUser,
    @Body(new ZodValidationPipe(previewNfeRequestSchema)) input: PreviewNfeRequest,
  ) {
    return this.nfe.preview(principal, input.xml);
  }

  @Post('import')
  importXml(
    @CurrentTenant() principal: AuthenticatedUser,
    @Body(new ZodValidationPipe(importNfeRequestSchema)) input: ImportNfeRequest,
  ) {
    return this.nfe.import(principal, input);
  }
}
