import { HttpStatus } from '@nestjs/common';
import Decimal from 'decimal.js';
import { and, eq, ne } from 'drizzle-orm';

import { AuditService } from '../audit/audit.module';
import { DomainError, domainProblem } from '../common/http';
import { toDecimal } from '../common/numeric';
import { environment } from '../config/environment';
import { DatabaseService } from '../database/database.service';
import {
  auditEvents,
  branches,
  fiscalDocumentItems,
  fiscalDocuments,
  organizations,
  products,
  purchaseOrderItems,
  purchaseOrders,
  suppliers,
  warehouses,
} from '../database/schema';
import type { AuthenticatedUser } from '../identity/identity.module';
import { assertPermission } from '../identity/permissions';
import { applySandboxStandIn, assertFiscalData, assertFiscalTransition, sandboxProtocol } from '../fiscal/document-rules';
import { nextFiscalNumber, sandboxAccessKey } from '../fiscal/fiscal.module';
import { calculateTaxSnapshot } from '../fiscal/tax-calculation';
import type { AppTransaction } from '../inventory/inventory.ledger';

export function inboundCfop(supplierState: string | null | undefined, branchState: string | null | undefined): string {
  const origin = supplierState?.trim().toUpperCase() ?? '';
  const destination = branchState?.trim().toUpperCase() ?? '';
  if (origin && destination && origin !== destination) return '2102';
  return '1102';
}

export async function issuePurchaseEntryNote(
  database: DatabaseService,
  audit: AuditService,
  principal: AuthenticatedUser,
  orderId: string,
  idempotencyKey: string,
) {
  assertPermission(principal, 'fiscal.issue');
  return database.db.transaction((tx) =>
    issueIn(tx, audit, principal, orderId, idempotencyKey),
  );
}

async function issueIn(
  tx: AppTransaction,
  audit: AuditService,
  principal: AuthenticatedUser,
  orderId: string,
  idempotencyKey: string,
) {
  const existing = await tx.query.fiscalDocuments.findFirst({
    where: and(
      eq(fiscalDocuments.organizationId, principal.organizationId),
      eq(fiscalDocuments.idempotencyKey, idempotencyKey),
    ),
  });
  if (existing) return visible(existing);

  const open = await tx.query.fiscalDocuments.findFirst({
    where: and(
      eq(fiscalDocuments.organizationId, principal.organizationId),
      eq(fiscalDocuments.purchaseOrderId, orderId),
      eq(fiscalDocuments.purpose, 'PURCHASE_ENTRY'),
      ne(fiscalDocuments.status, 'CANCELED'),
      ne(fiscalDocuments.status, 'REJECTED'),
    ),
  });
  if (open) return visible(open);

  const order = await tx.query.purchaseOrders.findFirst({
    where: and(eq(purchaseOrders.organizationId, principal.organizationId), eq(purchaseOrders.id, orderId)),
  });
  if (!order) throw new DomainError('Purchase order not found', HttpStatus.NOT_FOUND);
  if (order.status !== 'RECEIVED') {
    throw domainProblem(
      'PURCHASE_ENTRY_STATUS',
      'Dê entrada com a nota do fornecedor antes de gerar a nota de entrada da empresa.',
      HttpStatus.CONFLICT,
    );
  }

  const warehouse = await tx.query.warehouses.findFirst({
    where: and(eq(warehouses.organizationId, principal.organizationId), eq(warehouses.id, order.warehouseId)),
  });
  if (!warehouse?.branchId) throw new DomainError('Purchase has no branch', HttpStatus.CONFLICT);
  const [organization, branch, supplier] = await Promise.all([
    tx.query.organizations.findFirst({ where: eq(organizations.id, principal.organizationId) }),
    tx.query.branches.findFirst({
      where: and(eq(branches.organizationId, principal.organizationId), eq(branches.id, warehouse.branchId)),
    }),
    tx.query.suppliers.findFirst({
      where: and(eq(suppliers.organizationId, principal.organizationId), eq(suppliers.id, order.supplierId)),
    }),
  ]);
  if (!organization || !branch || !supplier) throw new DomainError('Purchase parties not found', HttpStatus.NOT_FOUND);

  const orderLines = await tx
    .select({
      productId: purchaseOrderItems.productId,
      quantity: purchaseOrderItems.quantity,
      unitCost: purchaseOrderItems.unitCost,
      name: products.name,
      sku: products.sku,
      unit: products.unit,
      ncm: products.ncm,
      icmsCst: products.icmsCst,
      icmsCsosn: products.icmsCsosn,
      pisCst: products.pisCst,
      cofinsCst: products.cofinsCst,
      icmsRate: products.icmsRate,
      pisRate: products.pisRate,
      cofinsRate: products.cofinsRate,
    })
    .from(purchaseOrderItems)
    .innerJoin(
      products,
      and(
        eq(products.organizationId, purchaseOrderItems.organizationId),
        eq(products.id, purchaseOrderItems.productId),
      ),
    )
    .where(
      and(
        eq(purchaseOrderItems.organizationId, principal.organizationId),
        eq(purchaseOrderItems.purchaseOrderId, order.id),
      ),
    );

  const interstate = Boolean(supplier.state && branch.state && supplier.state !== branch.state);
  const cfop = inboundCfop(supplier.state, branch.state);
  const lines = orderLines.map((line) => {
    const quantity = toDecimal(line.quantity);
    const taxSnapshot = calculateTaxSnapshot({
      quantity,
      unitPrice: line.unitCost,
      icmsRate: line.icmsRate,
      pisRate: line.pisRate,
      cofinsRate: line.cofinsRate,
    });
    return { ...line, quantity, cfop, taxSnapshot };
  });
  if (!lines.length) {
    throw domainProblem('FISCAL_NOTHING_TO_ISSUE', 'A compra não tem itens para a nota de entrada.', HttpStatus.CONFLICT);
  }

  const sandbox =
    environment().FISCAL_PROVIDER === 'sandbox' && branch.fiscalEnvironment === 'HOMOLOGATION';
  const stood = sandbox
    ? applySandboxStandIn({
        kind: 'NFE',
        organizationDocument: organization.document,
        branchState: branch.state,
        branchCity: branch.city,
        customerDocument: supplier.document,
        interstate,
        lines: lines.map((line) => ({ ncm: line.ncm, cfop: line.cfop, name: line.name })),
      })
    : null;
  if (stood) {
    lines.forEach((line, index) => {
      line.ncm = stood.lines[index]?.ncm ?? line.ncm;
      line.cfop = stood.lines[index]?.cfop ?? line.cfop;
    });
  }
  assertFiscalData({
    kind: 'NFE',
    organizationDocument: stood?.organizationDocument ?? organization.document,
    branchState: stood?.branchState ?? branch.state,
    branchCity: stood?.branchCity ?? branch.city,
    customerDocument: stood?.customerDocument ?? supplier.document,
    lines: lines.map((line) => ({ ncm: line.ncm, cfop: line.cfop, name: line.name })),
  });

  const series = branch.nfeSeries;
  const taxBaseTotal = lines.reduce((sum, line) => sum.plus(line.taxSnapshot.taxBase), new Decimal(0));
  const sumTax = (field: 'icmsAmount' | 'pisAmount' | 'cofinsAmount') => {
    const configured = lines.filter((line) => line.taxSnapshot[field] != null);
    if (!configured.length) return null;
    return configured
      .reduce((sum, line) => sum.plus(line.taxSnapshot[field]!), new Decimal(0))
      .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  };
  const [document] = await tx
    .insert(fiscalDocuments)
    .values({
      organizationId: principal.organizationId,
      branchId: branch.id,
      purchaseOrderId: order.id,
      purpose: 'PURCHASE_ENTRY',
      referencedAccessKey: order.nfeAccessKey,
      kind: 'NFE',
      status: 'QUEUED',
      environment: branch.fiscalEnvironment,
      series,
      payload: {
        orderNumber: order.number,
        nature: 'Compra para comercialização',
        customerDocument: stood?.customerDocument ?? supplier.document ?? null,
        sandbox,
        note: order.nfeAccessKey
          ? `Entrada da compra ${order.number} depois da nota do fornecedor.`
          : `Nota de entrada da compra ${order.number}.`,
      },
      taxBaseTotal: taxBaseTotal.toFixed(2),
      icmsTotal: sumTax('icmsAmount')?.toFixed(2) ?? null,
      pisTotal: sumTax('pisAmount')?.toFixed(2) ?? null,
      cofinsTotal: sumTax('cofinsAmount')?.toFixed(2) ?? null,
      idempotencyKey,
      createdBy: principal.userId,
    })
    .returning();

  await tx.insert(fiscalDocumentItems).values(
    lines.map((line) => ({
      organizationId: principal.organizationId,
      fiscalDocumentId: document!.id,
      productId: line.productId,
      quantity: line.quantity.toFixed(4),
      unitPrice: line.unitCost,
      lineTotal: line.taxSnapshot.lineTotal.toFixed(2),
      taxBase: line.taxSnapshot.taxBase.toFixed(2),
      ncm: line.ncm,
      cfop: line.cfop,
      icmsCst: line.icmsCst,
      icmsCsosn: line.icmsCsosn,
      icmsRate: line.taxSnapshot.icmsRate?.toFixed(4) ?? null,
      icmsAmount: line.taxSnapshot.icmsAmount?.toFixed(2) ?? null,
      pisCst: line.pisCst,
      pisRate: line.taxSnapshot.pisRate?.toFixed(4) ?? null,
      pisAmount: line.taxSnapshot.pisAmount?.toFixed(2) ?? null,
      cofinsCst: line.cofinsCst,
      cofinsRate: line.taxSnapshot.cofinsRate?.toFixed(4) ?? null,
      cofinsAmount: line.taxSnapshot.cofinsAmount?.toFixed(2) ?? null,
    })),
  );

  if (!sandbox) {
    return visible(document!);
  }

  assertFiscalTransition('QUEUED', 'SUBMITTED');
  assertFiscalTransition('SUBMITTED', 'AUTHORIZED');
  const number = await nextFiscalNumber(tx, principal.organizationId, branch.id, 'NFE', series);
  const [authorized] = await tx
    .update(fiscalDocuments)
    .set({
      status: 'AUTHORIZED',
      number,
      accessKey: sandboxAccessKey({
        state: branch.state ?? organization.state,
        document: branch.document ?? organization.document,
        series,
        number,
        model: '55',
      }),
      providerProtocol: sandboxProtocol(document!.id),
      authorizedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(fiscalDocuments.id, document!.id))
    .returning();
  await tx.insert(auditEvents).values(
    audit.event({
      organizationId: principal.organizationId,
      actorUserId: principal.userId,
      action: 'fiscal_document.authorized',
      entityType: 'fiscal_document',
      entityId: authorized!.id,
      payload: { purpose: 'PURCHASE_ENTRY', orderNumber: order.number, sandbox: true },
    }),
  );
  return visible(authorized!);
}

function visible<T extends { signedXml?: string | null }>(document: T): Omit<T, 'signedXml'> {
  const { signedXml, ...rest } = document;
  void signedXml;
  return rest;
}
