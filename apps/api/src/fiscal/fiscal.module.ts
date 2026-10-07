import { Body, Controller, Get, HttpCode, HttpStatus, Module, Param, Post } from '@nestjs/common';
import {
  IssueFiscalDocumentRequest,
  issueFiscalDocumentRequestSchema,
  uuidSchema,
} from '@kommex/contracts';
import Decimal from 'decimal.js';
import { and, eq, inArray, sql } from 'drizzle-orm';

import { AuditModule, AuditService } from '../audit/audit.module';
import { DomainError, ZodValidationPipe, domainProblem } from '../common/http';
import { toDecimal } from '../common/numeric';
import { environment } from '../config/environment';
import { DatabaseService } from '../database/database.service';
import {
  auditEvents,
  branches,
  customers,
  fiscalDocumentItems,
  fiscalDocuments,
  organizations,
  products,
  salesOrderItems,
  salesOrders,
  warehouses,
} from '../database/schema';
import { assertPermission, type AuthenticatedUser } from '../identity/identity.module';
import type { AppTransaction } from '../inventory/inventory.ledger';
import { CurrentTenant } from '../tenants/tenants.module';
import {
  FISCAL_CANCEL_WINDOW,
  FISCAL_PROVIDER_NOT_CONFIGURED,
  assertFiscalData,
  assertFiscalTransition,
  orderFiscalStatus,
  sandboxProtocol,
  withinCancelWindow,
} from './document-rules';
import { calculateTaxSnapshot } from './tax-calculation';

const INVOICEABLE = ['CONFIRMED', 'PICKING', 'SHIPPED'] as const;

@Controller('fiscal/documents')
export class FiscalController {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  list(@CurrentTenant() principal: AuthenticatedUser) {
    return this.database.db
      .select()
      .from(fiscalDocuments)
      .where(eq(fiscalDocuments.organizationId, principal.organizationId))
      .orderBy(sql`${fiscalDocuments.createdAt} desc`);
  }

  @Post()
  issue(
    @CurrentTenant() principal: AuthenticatedUser,
    @Body(new ZodValidationPipe(issueFiscalDocumentRequestSchema))
    input: IssueFiscalDocumentRequest,
  ) {
    assertPermission(principal, 'fiscal.issue');
    return this.database.db.transaction((tx) => this.issueIn(tx, principal, input));
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
  ) {
    assertPermission(principal, 'fiscal.cancel');
    return this.database.db.transaction((tx) => this.cancelIn(tx, principal, id));
  }

  private async issueIn(
    tx: AppTransaction,
    principal: AuthenticatedUser,
    input: IssueFiscalDocumentRequest,
  ) {
    const existing = await tx.query.fiscalDocuments.findFirst({
      where: and(
        eq(fiscalDocuments.organizationId, principal.organizationId),
        eq(fiscalDocuments.idempotencyKey, input.idempotencyKey),
      ),
    });
    if (existing) return { ...existing, idempotent: true };

    const order = await tx.query.salesOrders.findFirst({
      where: and(
        eq(salesOrders.organizationId, principal.organizationId),
        eq(salesOrders.id, input.salesOrderId),
      ),
    });
    if (!order) throw new DomainError('Sales order not found', HttpStatus.NOT_FOUND);
    if (!INVOICEABLE.includes(order.status as (typeof INVOICEABLE)[number])) {
      throw domainProblem(
        'FISCAL_ORDER_STATUS',
        'Only a confirmed sale can be invoiced',
        HttpStatus.CONFLICT,
      );
    }

    const warehouse = await tx.query.warehouses.findFirst({
      where: and(
        eq(warehouses.organizationId, principal.organizationId),
        eq(warehouses.id, order.warehouseId),
      ),
    });
    const branchId = order.branchId ?? warehouse?.branchId;
    if (!branchId) throw new DomainError('Sale has no branch', HttpStatus.CONFLICT);
    const [organization, branch] = await Promise.all([
      tx.query.organizations.findFirst({ where: eq(organizations.id, principal.organizationId) }),
      tx.query.branches.findFirst({
        where: and(
          eq(branches.organizationId, principal.organizationId),
          eq(branches.id, branchId),
        ),
      }),
    ]);
    if (!organization || !branch) throw new DomainError('Branch not found', HttpStatus.NOT_FOUND);

    const customer = order.customerId
      ? await tx.query.customers.findFirst({
          where: and(
            eq(customers.organizationId, principal.organizationId),
            eq(customers.id, order.customerId),
          ),
        })
      : undefined;

    const orderLines = await tx
      .select({
        productId: salesOrderItems.productId,
        quantity: salesOrderItems.quantity,
        unitPrice: salesOrderItems.unitPrice,
        name: products.name,
        ncm: products.ncm,
        cfopInternal: products.cfopInternal,
        cfopInterstate: products.cfopInterstate,
        icmsCst: products.icmsCst,
        icmsCsosn: products.icmsCsosn,
        pisCst: products.pisCst,
        cofinsCst: products.cofinsCst,
        icmsRate: products.icmsRate,
        pisRate: products.pisRate,
        cofinsRate: products.cofinsRate,
      })
      .from(salesOrderItems)
      .innerJoin(
        products,
        and(
          eq(products.organizationId, salesOrderItems.organizationId),
          eq(products.id, salesOrderItems.productId),
        ),
      )
      .where(
        and(
          eq(salesOrderItems.organizationId, principal.organizationId),
          eq(salesOrderItems.salesOrderId, order.id),
        ),
      );

    const authorized = await authorizedQuantities(tx, principal.organizationId, order.id);
    const interstate = Boolean(customer?.state && branch.state && customer.state !== branch.state);
    const lines = orderLines
      .map((line) => {
        const requested = input.items?.find((item) => item.productId === line.productId);
        const orderQty = toDecimal(line.quantity);
        const already = authorized.get(line.productId) ?? new Decimal(0);
        const quantity = requested ? toDecimal(requested.quantity) : orderQty.minus(already);
        const taxSnapshot = calculateTaxSnapshot({
          quantity,
          unitPrice: line.unitPrice,
          icmsRate: line.icmsRate,
          pisRate: line.pisRate,
          cofinsRate: line.cofinsRate,
        });
        return {
          ...line,
          quantity,
          cfop: interstate ? line.cfopInterstate : line.cfopInternal,
          taxSnapshot,
        };
      })
      .filter((line) => line.quantity.greaterThan(0));

    if (!lines.length) {
      throw domainProblem(
        'FISCAL_NOTHING_TO_ISSUE',
        'Nothing left to invoice',
        HttpStatus.CONFLICT,
      );
    }
    for (const line of lines) {
      const orderQty = toDecimal(
        orderLines.find((item) => item.productId === line.productId)!.quantity,
      );
      const already = authorized.get(line.productId) ?? new Decimal(0);
      if (already.plus(line.quantity).greaterThan(orderQty)) {
        throw domainProblem(
          'FISCAL_QUANTITY',
          'Invoice quantity exceeds the sale',
          HttpStatus.CONFLICT,
        );
      }
    }

    assertFiscalTransition('DRAFT', 'VALIDATED');
    assertFiscalData({
      kind: input.kind,
      organizationDocument: organization.document,
      branchState: branch.state,
      branchCity: branch.city,
      customerDocument: customer?.document,
      lines: lines.map((line) => ({ ncm: line.ncm, cfop: line.cfop, name: line.name })),
    });
    assertFiscalTransition('VALIDATED', 'QUEUED');

    const series = input.kind === 'NFCE' ? branch.nfceSeries : branch.nfeSeries;
    const taxBaseTotal = lines.reduce(
      (sum, line) => sum.plus(line.taxSnapshot.taxBase),
      new Decimal(0),
    );
    const taxTotal = (field: 'icmsAmount' | 'pisAmount' | 'cofinsAmount') => {
      const configured = lines.filter((line) => line.taxSnapshot[field] != null);
      if (!configured.length) return null;
      return configured
        .reduce((sum, line) => sum.plus(line.taxSnapshot[field]!), new Decimal(0))
        .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    };
    const icmsTotal = taxTotal('icmsAmount');
    const pisTotal = taxTotal('pisAmount');
    const cofinsTotal = taxTotal('cofinsAmount');
    const [document] = await tx
      .insert(fiscalDocuments)
      .values({
        organizationId: principal.organizationId,
        branchId: branch.id,
        salesOrderId: order.id,
        kind: input.kind,
        status: 'QUEUED',
        environment: branch.fiscalEnvironment,
        series,
        payload: {
          orderNumber: order.number,
          customerDocument: customer?.document ?? null,
          note: 'Internal estimate from explicitly configured product rates. This is not a SEFAZ XML or legally validated taxation.',
        },
        taxBaseTotal: taxBaseTotal.toFixed(2),
        icmsTotal: icmsTotal?.toFixed(2) ?? null,
        pisTotal: pisTotal?.toFixed(2) ?? null,
        cofinsTotal: cofinsTotal?.toFixed(2) ?? null,
        idempotencyKey: input.idempotencyKey,
        createdBy: principal.userId,
      })
      .returning();

    await tx.insert(fiscalDocumentItems).values(
      lines.map((line) => ({
        organizationId: principal.organizationId,
        fiscalDocumentId: document!.id,
        productId: line.productId,
        quantity: line.quantity.toFixed(4),
        unitPrice: line.unitPrice,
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

    const provider = environment().FISCAL_PROVIDER;
    if (provider !== 'sandbox' || branch.fiscalEnvironment !== 'HOMOLOGATION') {
      if (order.fiscalStatus === 'NONE' || order.fiscalStatus === 'REJECTED') {
        await tx
          .update(salesOrders)
          .set({ fiscalStatus: 'PENDING', updatedAt: new Date() })
          .where(eq(salesOrders.id, order.id));
      }
      return {
        ...document!,
        status: 'QUEUED',
        code: FISCAL_PROVIDER_NOT_CONFIGURED,
        idempotent: false,
      };
    }

    assertFiscalTransition('QUEUED', 'SUBMITTED');
    assertFiscalTransition('SUBMITTED', 'AUTHORIZED');
    const number = await nextFiscalNumber(
      tx,
      principal.organizationId,
      branch.id,
      input.kind,
      series,
    );
    const [authorizedDocument] = await tx
      .update(fiscalDocuments)
      .set({
        status: 'AUTHORIZED',
        number,
        providerProtocol: sandboxProtocol(document!.id),
        authorizedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(fiscalDocuments.id, document!.id))
      .returning();

    await refreshOrderFiscalStatus(tx, principal.organizationId, order.id);
    await tx.insert(auditEvents).values(
      this.audit.event({
        organizationId: principal.organizationId,
        actorUserId: principal.userId,
        action: 'fiscal_document.authorized',
        entityType: 'fiscal_document',
        entityId: document!.id,
        payload: { protocol: sandboxProtocol(document!.id), sandbox: true },
      }),
    );
    return { ...authorizedDocument!, idempotent: false };
  }

  private async cancelIn(tx: AppTransaction, principal: AuthenticatedUser, documentId: string) {
    const document = await tx.query.fiscalDocuments.findFirst({
      where: and(
        eq(fiscalDocuments.organizationId, principal.organizationId),
        eq(fiscalDocuments.id, documentId),
      ),
    });
    if (!document) throw new DomainError('Fiscal document not found', HttpStatus.NOT_FOUND);
    if (document.status === 'CANCELED') return { ...document, idempotent: true };
    assertFiscalTransition(document.status as 'AUTHORIZED', 'CANCELED');
    const branch = await tx.query.branches.findFirst({
      where: and(
        eq(branches.organizationId, principal.organizationId),
        eq(branches.id, document.branchId),
      ),
    });
    const minutes =
      document.kind === 'NFCE'
        ? (branch?.nfceCancelMinutes ?? 30)
        : (branch?.nfeCancelMinutes ?? 1440);
    if (!document.authorizedAt || !withinCancelWindow(document.authorizedAt, minutes, new Date())) {
      throw domainProblem(
        FISCAL_CANCEL_WINDOW,
        'The fiscal cancel window has expired',
        HttpStatus.CONFLICT,
      );
    }
    const [canceled] = await tx
      .update(fiscalDocuments)
      .set({ status: 'CANCELED', canceledAt: new Date(), updatedAt: new Date() })
      .where(eq(fiscalDocuments.id, document.id))
      .returning();
    await refreshOrderFiscalStatus(tx, principal.organizationId, document.salesOrderId);
    return { ...canceled!, idempotent: false };
  }
}

async function nextFiscalNumber(
  tx: AppTransaction,
  organizationId: string,
  branchId: string,
  kind: string,
  series: string,
): Promise<number> {
  const rows = await tx.execute<{ last_number: number }>(sql`
    INSERT INTO fiscal_number_sequences (organization_id, branch_id, kind, series, last_number)
    VALUES (${organizationId}, ${branchId}, ${kind}, ${series}, 1)
    ON CONFLICT (organization_id, branch_id, kind, series)
    DO UPDATE SET last_number = fiscal_number_sequences.last_number + 1
    RETURNING last_number
  `);
  const last = rows.rows[0]?.last_number;
  if (!last) throw new DomainError('Could not allocate fiscal number');
  return last;
}

async function authorizedQuantities(tx: AppTransaction, organizationId: string, orderId: string) {
  const docs = await tx
    .select({ id: fiscalDocuments.id })
    .from(fiscalDocuments)
    .where(
      and(
        eq(fiscalDocuments.organizationId, organizationId),
        eq(fiscalDocuments.salesOrderId, orderId),
        eq(fiscalDocuments.status, 'AUTHORIZED'),
      ),
    );
  const totals = new Map<string, Decimal>();
  if (!docs.length) return totals;
  const items = await tx
    .select()
    .from(fiscalDocumentItems)
    .where(
      and(
        eq(fiscalDocumentItems.organizationId, organizationId),
        inArray(
          fiscalDocumentItems.fiscalDocumentId,
          docs.map((doc) => doc.id),
        ),
      ),
    );
  for (const item of items) {
    totals.set(item.productId, (totals.get(item.productId) ?? new Decimal(0)).plus(item.quantity));
  }
  return totals;
}

async function refreshOrderFiscalStatus(
  tx: AppTransaction,
  organizationId: string,
  orderId: string,
) {
  const lines = await tx
    .select({ productId: salesOrderItems.productId, quantity: salesOrderItems.quantity })
    .from(salesOrderItems)
    .where(
      and(
        eq(salesOrderItems.organizationId, organizationId),
        eq(salesOrderItems.salesOrderId, orderId),
      ),
    );
  const authorized = await authorizedQuantities(tx, organizationId, orderId);
  const status = orderFiscalStatus(
    new Map([...authorized].map(([id, quantity]) => [id, quantity.toNumber()])),
    new Map(lines.map((line) => [line.productId, Number(line.quantity)])),
  );
  await tx
    .update(salesOrders)
    .set({ fiscalStatus: status, updatedAt: new Date() })
    .where(and(eq(salesOrders.organizationId, organizationId), eq(salesOrders.id, orderId)));
}

@Module({
  imports: [AuditModule],
  controllers: [FiscalController],
})
export class FiscalModule {}
