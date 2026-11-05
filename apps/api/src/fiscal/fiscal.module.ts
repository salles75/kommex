import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Module, Param, Post, Query } from '@nestjs/common';
import {
  IssueFiscalDocumentRequest,
  IssueReturnFiscalDocumentRequest,
  CorrectFiscalDocumentRequest,
  UploadFiscalCertificateRequest,
  issueFiscalDocumentRequestSchema,
  issueReturnFiscalDocumentRequestSchema,
  correctFiscalDocumentRequestSchema,
  uploadFiscalCertificateRequestSchema,
  uuidSchema,
} from '@kommex/contracts';
import Decimal from 'decimal.js';
import { and, desc, eq, getTableColumns, inArray, ne, sql } from 'drizzle-orm';

import { AuditModule, AuditService } from '../audit/audit.module';
import { DomainError, ZodValidationPipe, domainProblem } from '../common/http';
import { toDecimal } from '../common/numeric';
import { environment } from '../config/environment';
import { DatabaseService } from '../database/database.service';
import {
  auditEvents,
  branches,
  customers,
  fiscalCertificates,
  fiscalCorrections,
  fiscalDocumentItems,
  fiscalDocuments,
  organizations,
  products,
  purchaseOrders,
  purchaseReturnItems,
  purchaseReturns,
  receivables,
  salePayments,
  salesOrderItems,
  salesOrders,
  salesReturnItems,
  salesReturns,
  suppliers,
  warehouses,
} from '../database/schema';
import { assertPermission, type AuthenticatedUser } from '../identity/identity.module';
import type { AppTransaction } from '../inventory/inventory.ledger';
import { CurrentTenant } from '../tenants/tenants.module';
import {
  FISCAL_CANCEL_WINDOW,
  FISCAL_PROVIDER_NOT_CONFIGURED,
  assertFiscalData,
  assertFiscalKind,
  assertFiscalTransition,
  assertCorrectionAllowed,
  assertNfceAmount,
  nfeOperationGaps,
  orderFiscalStatus,
  applySandboxStandIn,
  sandboxProtocol,
  withinCancelWindow,
} from './document-rules';
import { renderDanfe, type DanfeModel } from './danfe';
import { returnNoteRule, selectReturnReference, statesAreInterstate } from './return-note';
import { blockedIbsCbs, calculateIbsCbs, emptyIbsCbs, ibsCbsXmlLine, type IbsCbsCalculation } from './ibs-cbs';
import { renderNfceDanfe, type NfceReceipt } from './nfce-danfe';
import { qrCodeUrl } from './sefaz/endpoints';
import { nfceQrCode } from './sefaz/qrcode';
import { calculateDifal, calculateTaxSnapshot } from './tax-calculation';
import { openSecret, sealSecret } from '../marketplace/marketplace-secret';
import { buildRealNote, crtFromRegime, realFiscalGaps, signedCancel, signedCorrection, signNote } from './sefaz/prepare';
import { buildAccessKey, emissionStamp, numericCode } from './sefaz/access-key';
import { hardwareCertificateMessage, inspectCertificate } from './sefaz/certificate-kind';
import { authorizeNote, cancelNote, type SefazAnswer } from './sefaz/transmit';
import { lineTaxAmounts } from './sefaz/xml';
import { z } from 'zod';

const fiscalPreviewQuerySchema = z.object({
  salesOrderId: uuidSchema,
  kind: z.literal('NFE').default('NFE'),
  check: z.enum(['0', '1']).optional(),
});

const INVOICEABLE = ['CONFIRMED', 'PICKING', 'SHIPPED'] as const;

function assessIbsCbsLine(input: {
  enabled: boolean;
  year: number;
  crt: string | null;
  code: string;
  name: string;
  ncm: string | null;
  cfop: string | null;
  unit: string;
  quantity: string;
  unitPrice: string;
  lineTotal: Decimal;
  originCode: string | null;
  icmsCst: string | null;
  icmsCsosn: string | null;
  icmsRate: string | null;
  pisCst: string | null;
  pisRate: string | null;
  cofinsCst: string | null;
  cofinsRate: string | null;
  ibsCbsCst: string | null;
  cClassTrib: string | null;
}): IbsCbsCalculation {
  if (!input.enabled) return emptyIbsCbs();
  if (!input.crt) return blockedIbsCbs(input.ibsCbsCst, input.cClassTrib, 'O CRT da empresa ainda não está definido.');
  try {
    const amounts = lineTaxAmounts(
      {
        code: input.code,
        name: input.name,
        ncm: input.ncm ?? '',
        cfop: input.cfop ?? '',
        unit: input.unit,
        quantity: input.quantity,
        unitPrice: input.unitPrice,
        lineTotal: input.lineTotal.toFixed(2),
        originCode: input.originCode,
        icmsCst: input.icmsCst,
        icmsCsosn: input.icmsCsosn,
        icmsRate: input.icmsRate,
        pisCst: input.pisCst,
        pisRate: input.pisRate,
        cofinsCst: input.cofinsCst,
        cofinsRate: input.cofinsRate,
      },
      input.crt,
    );
    return calculateIbsCbs({
      year: input.year,
      lineTotal: input.lineTotal,
      icmsAmount: amounts.icms,
      pisAmount: amounts.pis,
      cofinsAmount: amounts.cofins,
      cst: input.ibsCbsCst,
      cClassTrib: input.cClassTrib,
    });
  } catch (error) {
    const reason =
      error instanceof Error ? error.message : 'O ICMS, o PIS ou a COFINS deste item não fecha a base do IBS e da CBS.';
    return blockedIbsCbs(input.ibsCbsCst, input.cClassTrib, reason);
  }
}

function ibsCbsGaps(lines: Array<{ ibsCbs: IbsCbsCalculation }>): string[] {
  return lines.flatMap((line, index) =>
    line.ibsCbs.status === 'ready' ? [] : [`IBS e CBS do item ${index + 1}: ${line.ibsCbs.reason}`],
  );
}

function visibleDocument<T extends { signedXml?: string | null }>(document: T): Omit<T, 'signedXml'> {
  const { signedXml, ...visible } = document;
  void signedXml;
  return visible;
}

@Controller('fiscal/documents')
export class FiscalController {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  list(@CurrentTenant() principal: AuthenticatedUser) {
    const { signedXml, ...columns } = getTableColumns(fiscalDocuments);
    void signedXml;
    return this.database.db
      .select({
        ...columns,
        hasXml: sql<boolean>`(${fiscalDocuments.signedXml} is not null)`.as('has_xml'),
      })
      .from(fiscalDocuments)
      .where(eq(fiscalDocuments.organizationId, principal.organizationId))
      .orderBy(sql`${fiscalDocuments.createdAt} desc`);
  }

  @Get('preview')
  async preview(
    @CurrentTenant() principal: AuthenticatedUser,
    @Query(new ZodValidationPipe(fiscalPreviewQuerySchema))
    query: z.infer<typeof fiscalPreviewQuerySchema>,
  ) {
    assertPermission(principal, 'fiscal.issue');
    const draft = await this.draftMirror(principal.organizationId, query.salesOrderId);
    if (query.check === '1') return { gaps: draft.gaps, ready: draft.gaps.length === 0 };
    const pdf = await renderDanfe(draft.model);
    const orderNumber = draft.model.orderNumber ?? 'pedido';
    return {
      gaps: draft.gaps,
      ready: draft.gaps.length === 0,
      fileName: `espelho-nfe-${orderNumber}.pdf`,
      contentBase64: pdf.toString('base64'),
    };
  }

  @Get(':id/danfe')
  async danfe(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
  ) {
    const [existing] = await this.database.db
      .select({ kind: fiscalDocuments.kind })
      .from(fiscalDocuments)
      .where(and(eq(fiscalDocuments.organizationId, principal.organizationId), eq(fiscalDocuments.id, id)))
      .limit(1);
    if (!existing) throw new DomainError('Fiscal document not found', HttpStatus.NOT_FOUND);
    if (existing.kind === 'NFCE') {
      const receipt = await this.nfceModel(principal.organizationId, id);
      const pdf = await renderNfceDanfe(receipt);
      const number = String(receipt.number ?? 0).padStart(6, '0');
      return { fileName: `danfe-nfce-${number}.pdf`, contentBase64: pdf.toString('base64') };
    }
    const model = await this.danfeModel(principal.organizationId, id);
    const pdf = await renderDanfe(model);
    const number = String(model.number ?? 0).padStart(6, '0');
    return {
      fileName: `danfe-nfe-${number}.pdf`,
      contentBase64: pdf.toString('base64'),
    };
  }

  @Get(':id/xml')
  async xml(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
  ) {
    const [existing] = await this.database.db
      .select({
        kind: fiscalDocuments.kind,
        number: fiscalDocuments.number,
        signedXml: fiscalDocuments.signedXml,
      })
      .from(fiscalDocuments)
      .where(and(eq(fiscalDocuments.organizationId, principal.organizationId), eq(fiscalDocuments.id, id)))
      .limit(1);
    if (!existing) throw new DomainError('Fiscal document not found', HttpStatus.NOT_FOUND);
    if (!existing.signedXml) {
      throw new DomainError('Esta nota não tem XML assinado.', HttpStatus.CONFLICT);
    }
    const prefix = existing.kind === 'NFCE' ? 'nfce' : 'nfe';
    const number = String(existing.number ?? 0).padStart(6, '0');
    return {
      fileName: `${prefix}-${number}.xml`,
      contentBase64: Buffer.from(existing.signedXml, 'utf8').toString('base64'),
    };
  }

  @Post()
  async issue(
    @CurrentTenant() principal: AuthenticatedUser,
    @Body(new ZodValidationPipe(issueFiscalDocumentRequestSchema))
    input: IssueFiscalDocumentRequest,
  ) {
    assertPermission(principal, 'fiscal.issue');
    const prepared = await this.database.db.transaction((tx) => this.issueIn(tx, principal, input));
    if (!prepared.transmission) return visibleDocument(prepared.document);
    let answer: SefazAnswer;
    let linkDown = false;
    try {
      answer = await authorizeNote({
        state: prepared.transmission.state,
        model: prepared.transmission.model,
        environment: prepared.transmission.environment,
        signedNfe: prepared.transmission.signedXml,
        pfx: prepared.transmission.pfx,
        password: prepared.transmission.password,
      });
    } catch (error) {
      linkDown = true;
      answer = {
        authorized: false,
        canceled: false,
        protocol: null,
        code: null,
        reason: error instanceof Error ? error.message : 'Falha ao falar com a SEFAZ',
      };
    }
    return this.database.db.transaction((tx) =>
      this.finishSefaz(tx, principal, prepared.document.id, answer, linkDown),
    );
  }

  @Post('returns')
  async issueReturn(
    @CurrentTenant() principal: AuthenticatedUser,
    @Body(new ZodValidationPipe(issueReturnFiscalDocumentRequestSchema))
    input: IssueReturnFiscalDocumentRequest,
  ) {
    assertPermission(principal, 'fiscal.issue');
    const prepared = await this.database.db.transaction((tx) => this.issueReturnIn(tx, principal, input));
    if (!prepared.transmission) return visibleDocument(prepared.document);
    let answer: SefazAnswer;
    try {
      answer = await authorizeNote({
        state: prepared.transmission.state,
        model: prepared.transmission.model,
        environment: prepared.transmission.environment,
        signedNfe: prepared.transmission.signedXml,
        pfx: prepared.transmission.pfx,
        password: prepared.transmission.password,
      });
    } catch (error) {
      answer = {
        authorized: false,
        canceled: false,
        protocol: null,
        code: null,
        reason: error instanceof Error ? error.message : 'Falha ao falar com a SEFAZ',
      };
    }
    return this.database.db.transaction((tx) =>
      this.finishSefaz(tx, principal, prepared.document.id, answer),
    );
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  async cancel(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
  ) {
    assertPermission(principal, 'fiscal.cancel');
    const prepared = await this.database.db.transaction((tx) => this.cancelIn(tx, principal, id));
    if (!prepared.transmission) return visibleDocument(prepared.document);
    let answer: SefazAnswer;
    try {
      answer = await cancelNote({
        state: prepared.transmission.state,
        model: prepared.transmission.model,
        environment: prepared.transmission.environment,
        eventXml: prepared.transmission.eventXml,
        pfx: prepared.transmission.pfx,
        password: prepared.transmission.password,
      });
    } catch (error) {
      throw domainProblem(
        'FISCAL_SEFAZ',
        error instanceof Error ? error.message : 'Falha ao cancelar na SEFAZ',
        HttpStatus.BAD_GATEWAY,
      );
    }
    if (!answer.canceled) {
      throw domainProblem(
        'FISCAL_SEFAZ',
        answer.reason,
        HttpStatus.CONFLICT,
      );
    }
    return this.database.db.transaction(async (tx) => {
      const [canceled] = await tx
        .update(fiscalDocuments)
        .set({
          status: 'CANCELED',
          cancelProtocol: answer.protocol,
          canceledAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(fiscalDocuments.id, prepared.document.id))
        .returning();
      await refreshOrderFiscalStatus(tx, principal.organizationId, prepared.document.salesOrderId);
      return visibleDocument({ ...canceled!, idempotent: false });
    });
  }

  @Post(':id/corrections')
  async correct(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Body(new ZodValidationPipe(correctFiscalDocumentRequestSchema))
    input: CorrectFiscalDocumentRequest,
  ) {
    assertPermission(principal, 'fiscal.issue');
    return this.database.db.transaction((tx) => this.correctIn(tx, principal, id, input));
  }

  private async correctIn(
    tx: AppTransaction,
    principal: AuthenticatedUser,
    documentId: string,
    input: CorrectFiscalDocumentRequest,
  ) {
    const document = await tx.query.fiscalDocuments.findFirst({
      where: and(
        eq(fiscalDocuments.organizationId, principal.organizationId),
        eq(fiscalDocuments.id, documentId),
      ),
    });
    if (!document) throw new DomainError('Fiscal document not found', HttpStatus.NOT_FOUND);
    assertCorrectionAllowed(document.kind === 'NFCE' ? 'NFCE' : 'NFE', document.status);
    const replay = await tx.query.fiscalCorrections.findFirst({
      where: and(
        eq(fiscalCorrections.organizationId, principal.organizationId),
        eq(fiscalCorrections.idempotencyKey, input.idempotencyKey),
      ),
    });
    if (replay) return { ...replay, idempotent: true, createdAt: replay.createdAt.toISOString() };
    const [last] = await tx
      .select({ sequence: fiscalCorrections.sequence })
      .from(fiscalCorrections)
      .where(
        and(
          eq(fiscalCorrections.organizationId, principal.organizationId),
          eq(fiscalCorrections.fiscalDocumentId, document.id),
        ),
      )
      .orderBy(desc(fiscalCorrections.sequence))
      .limit(1);
    const sequence = (last?.sequence ?? 0) + 1;
    if (sequence > 20) {
      throw domainProblem(
        'FISCAL_CCE_LIMIT',
        'A NF-e já tem o máximo de 20 cartas de correção.',
        HttpStatus.CONFLICT,
      );
    }
    const real =
      Boolean(document.accessKey) &&
      Boolean(document.providerProtocol) &&
      !document.providerProtocol!.startsWith('SANDBOX');
    let protocol = `SANDBOX-CCE-${document.id.slice(0, 8)}-${sequence}`;
    if (real) {
      const stored = await tx.query.fiscalCertificates.findFirst({
        where: and(
          eq(fiscalCertificates.organizationId, principal.organizationId),
          eq(fiscalCertificates.branchId, document.branchId),
        ),
      });
      const [organization, branch] = await Promise.all([
        tx.query.organizations.findFirst({ where: eq(organizations.id, principal.organizationId) }),
        tx.query.branches.findFirst({
          where: and(eq(branches.organizationId, principal.organizationId), eq(branches.id, document.branchId)),
        }),
      ]);
      if (!stored || !organization || !branch?.state) {
        throw domainProblem(
          'FISCAL_SEFAZ',
          'O certificado desta filial não está mais disponível para a carta de correção.',
          HttpStatus.CONFLICT,
        );
      }
      if (stored.keyMode === 'HARDWARE') {
        throw domainProblem(
          'FISCAL_CERTIFICATE_HARDWARE',
          hardwareCertificateMessage(stored.kind),
          HttpStatus.UNPROCESSABLE_ENTITY,
        );
      }
      const pfxBase64 = openSecret(stored.pfxSealed);
      const password = openSecret(stored.passwordSealed);
      const answer = await cancelNote({
        state: branch.state,
        model: '55',
        environment: document.environment === 'PRODUCTION' ? 'PRODUCTION' : 'HOMOLOGATION',
        eventXml: signedCorrection({
          accessKey: document.accessKey!,
          cnpj: branch.document ?? organization.document ?? '',
          state: branch.state,
          environment: document.environment === 'PRODUCTION' ? 'PRODUCTION' : 'HOMOLOGATION',
          sequence: String(sequence),
          text: input.text,
          pfxBase64,
          password,
        }),
        pfx: Buffer.from(pfxBase64, 'base64'),
        password,
      });
      if (!answer.canceled) {
        throw domainProblem('FISCAL_SEFAZ', answer.reason, HttpStatus.CONFLICT);
      }
      protocol = answer.protocol ?? protocol;
    }
    const [created] = await tx
      .insert(fiscalCorrections)
      .values({
        organizationId: principal.organizationId,
        fiscalDocumentId: document.id,
        sequence,
        text: input.text,
        protocol,
        idempotencyKey: input.idempotencyKey,
        createdBy: principal.userId,
      })
      .returning();
    await tx.insert(auditEvents).values(
      this.audit.event({
        organizationId: principal.organizationId,
        actorUserId: principal.userId,
        action: 'fiscal_document.corrected',
        entityType: 'fiscal_document',
        entityId: document.id,
        payload: { sequence, protocol },
      }),
    );
    return { ...created!, idempotent: false, createdAt: created!.createdAt.toISOString() };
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
    if (existing) return { document: { ...existing, idempotent: true }, transmission: null };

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
    const channel = order.channel === 'COUNTER' || order.channel === 'FIELD' ? order.channel : 'ORDER';
    assertFiscalKind({
      kind: input.kind,
      channel,
      carrierName: order.carrierName,
      customer: customer ? { taxPayerType: customer.taxPayerType } : null,
      customerState: customer?.state,
      issuerState: branch.state,
    });
    assertNfceAmount({
      kind: input.kind,
      total: order.total,
      maxAmount: branch.nfceMaxAmount,
      contingencyMaxAmount: branch.nfceContingencyMaxAmount,
      contingency: input.contingency === true,
    });
    if (input.contingency && input.kind !== 'NFCE') {
      throw domainProblem(
        'FISCAL_CONTINGENCY',
        'A contingência offline é só da NFC-e.',
        HttpStatus.CONFLICT,
      );
    }
    const queued = await tx.query.fiscalDocuments.findFirst({
      where: and(
        eq(fiscalDocuments.organizationId, principal.organizationId),
        eq(fiscalDocuments.salesOrderId, order.id),
        eq(fiscalDocuments.purpose, 'SALE'),
        inArray(fiscalDocuments.status, ['QUEUED', 'SUBMITTED']),
      ),
    });
    if (queued?.signedXml) {
      const stored = await tx.query.fiscalCertificates.findFirst({
        where: and(
          eq(fiscalCertificates.organizationId, principal.organizationId),
          eq(fiscalCertificates.branchId, queued.branchId),
        ),
      });
      if (!stored || stored.keyMode === 'HARDWARE') {
        throw domainProblem(
          'FISCAL_PENDING',
          'A nota já está assinada e na fila. Reimprima o cupom e retransmita quando o certificado em arquivo estiver disponível.',
          HttpStatus.CONFLICT,
        );
      }
      const pfxBase64 = openSecret(stored.pfxSealed);
      return {
        document: { ...queued, idempotent: false },
        transmission: {
          state: branch.state ?? '',
          model: queued.kind === 'NFCE' ? ('65' as const) : ('55' as const),
          environment: queued.environment === 'PRODUCTION' ? ('PRODUCTION' as const) : ('HOMOLOGATION' as const),
          signedXml: queued.signedXml,
          pfx: Buffer.from(pfxBase64, 'base64'),
          password: openSecret(stored.passwordSealed),
        },
      };
    }
    if (queued) {
      const provider = environment().FISCAL_PROVIDER;
      if (provider === 'sandbox' && branch.fiscalEnvironment === 'HOMOLOGATION') {
        const number =
          queued.number ??
          (await nextFiscalNumber(tx, principal.organizationId, branch.id, queued.kind, queued.series));
        const [authorizedDocument] = await tx
          .update(fiscalDocuments)
          .set({
            status: 'AUTHORIZED',
            number,
            accessKey:
              queued.accessKey ??
              sandboxAccessKey({
                state: branch.state ?? '',
                document: branch.document,
                series: queued.series,
                number,
                model: queued.kind === 'NFCE' ? '65' : '55',
              }),
            providerProtocol: sandboxProtocol(queued.id),
            authorizedAt: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(fiscalDocuments.id, queued.id))
          .returning();
        await refreshOrderFiscalStatus(tx, principal.organizationId, order.id);
        return { document: { ...authorizedDocument!, idempotent: false }, transmission: null };
      }
      throw domainProblem(
        'FISCAL_PENDING',
        'A venda está paga e a nota ficou pendente. Reimprima a contingência ou tente de novo quando a SEFAZ responder.',
        HttpStatus.CONFLICT,
      );
    }

    const orderLines = await tx
      .select({
        productId: salesOrderItems.productId,
        quantity: salesOrderItems.quantity,
        unitPrice: salesOrderItems.unitPrice,
        name: products.name,
        sku: products.sku,
        unit: products.unit,
        originCode: products.originCode,
        ncm: products.ncm,
        cfopInternal: products.cfopInternal,
        cfopInterstate: products.cfopInterstate,
        icmsCst: products.icmsCst,
        icmsCsosn: products.icmsCsosn,
        pisCst: products.pisCst,
        cofinsCst: products.cofinsCst,
        icmsRate: products.icmsRate,
        icmsDestinationRate: products.icmsDestinationRate,
        pisRate: products.pisRate,
        cofinsRate: products.cofinsRate,
        ibsCbsCst: products.ibsCbsCst,
        cClassTrib: products.cClassTrib,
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
        const cfop = interstate ? line.cfopInterstate : line.cfopInternal;
        const ibsCbs = assessIbsCbsLine({
          enabled: organization.ibsCbsEmission,
          year: new Date().getFullYear(),
          crt: crtFromRegime(branch.crt, organization.taxRegime),
          code: line.sku,
          name: line.name,
          ncm: line.ncm,
          cfop,
          unit: line.unit,
          quantity: quantity.toFixed(4),
          unitPrice: line.unitPrice,
          lineTotal: taxSnapshot.lineTotal,
          originCode: line.originCode,
          icmsCst: line.icmsCst,
          icmsCsosn: line.icmsCsosn,
          icmsRate: line.icmsRate,
          pisCst: line.pisCst,
          pisRate: line.pisRate,
          cofinsCst: line.cofinsCst,
          cofinsRate: line.cofinsRate,
          ibsCbsCst: line.ibsCbsCst,
          cClassTrib: line.cClassTrib,
        });
        return {
          ...line,
          quantity,
          cfop,
          taxSnapshot,
          ibsCbs,
        };
      })
      .filter((line) => line.quantity.greaterThan(0));

    if (!lines.length) {
      throw domainProblem(
        'FISCAL_NOTHING_TO_ISSUE',
        'A nota desta venda já foi emitida. Não há itens pendentes para outra NFC-e ou NF-e.',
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

    const certificate = await tx.query.fiscalCertificates.findFirst({
      where: and(
        eq(fiscalCertificates.organizationId, principal.organizationId),
        eq(fiscalCertificates.branchId, branch.id),
      ),
    });
    const sandbox =
      !certificate &&
      environment().FISCAL_PROVIDER === 'sandbox' &&
      branch.fiscalEnvironment === 'HOMOLOGATION';
    const stood = sandbox
      ? applySandboxStandIn({
          kind: input.kind,
          organizationDocument: organization.document,
          branchState: branch.state,
          branchCity: branch.city,
          customerDocument: customer?.document ?? null,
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
    assertFiscalTransition('DRAFT', 'VALIDATED');
    assertFiscalData({
      kind: input.kind,
      organizationDocument: stood?.organizationDocument ?? organization.document,
      branchState: stood?.branchState ?? branch.state,
      branchCity: stood?.branchCity ?? branch.city,
      customerDocument: stood?.customerDocument ?? customer?.document,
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
    const consumerInterstate =
      input.kind === 'NFE' && interstate && customer?.taxPayerType !== 'CONTRIBUTOR';
    const difalTotal = consumerInterstate
      ? lines.reduce((sum, line) => {
          const part = calculateDifal({
            taxBase: line.taxSnapshot.taxBase,
            originRate: line.icmsRate,
            destinationRate: line.icmsDestinationRate,
          });
          return part ? sum.plus(part) : sum;
        }, new Decimal(0))
      : null;
    const readyIbs = lines.filter((line) => line.ibsCbs.status === 'ready');
    const sumIbs = (pick: (item: IbsCbsCalculation) => string | null) =>
      readyIbs.length
        ? readyIbs.reduce((sum, line) => sum.plus(pick(line.ibsCbs) ?? 0), new Decimal(0)).toFixed(2)
        : null;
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
          customerDocument: stood?.customerDocument ?? customer?.document ?? null,
          sandbox: sandbox,
          testFillers: stood?.filled ?? [],
          note: sandbox
            ? 'Documento de teste da homologação. Não é NFC-e nem NF-e da SEFAZ. Campos que faltavam foram preenchidos só nesta emissão.'
            : 'Internal estimate from explicitly configured product rates. This is not a SEFAZ XML or legally validated taxation.',
          difalTotal: difalTotal?.toFixed(2) ?? null,
        },
        taxBaseTotal: taxBaseTotal.toFixed(2),
        icmsTotal: icmsTotal?.toFixed(2) ?? null,
        pisTotal: pisTotal?.toFixed(2) ?? null,
        cofinsTotal: cofinsTotal?.toFixed(2) ?? null,
        ibsCbsBaseTotal: sumIbs((item) => item.base),
        ibsUfTotal: sumIbs((item) => item.ibsUfAmount),
        ibsMunTotal: sumIbs((item) => item.ibsMunAmount),
        cbsTotal: sumIbs((item) => item.cbsAmount),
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
        ibsCbsCst: line.ibsCbs.cst,
        cClassTrib: line.ibsCbs.cClassTrib,
        ibsCbsBase: line.ibsCbs.base,
        ibsUfRate: line.ibsCbs.ibsUfRate,
        ibsUfAmount: line.ibsCbs.ibsUfAmount,
        ibsMunRate: line.ibsCbs.ibsMunRate,
        ibsMunAmount: line.ibsCbs.ibsMunAmount,
        cbsRate: line.ibsCbs.cbsRate,
        cbsAmount: line.ibsCbs.cbsAmount,
      })),
    );

    if (certificate) {
      if (certificate.keyMode === 'HARDWARE') {
        throw domainProblem(
          'FISCAL_CERTIFICATE_HARDWARE',
          hardwareCertificateMessage(certificate.kind),
          HttpStatus.UNPROCESSABLE_ENTITY,
        );
      }
      const crt = crtFromRegime(branch.crt, organization.taxRegime);
      const issuer = {
        document: branch.document ?? organization.document ?? '',
        name: organization.name,
        stateRegistration: branch.stateRegistration ?? organization.stateRegistration,
        street: branch.street ?? organization.street ?? '',
        number: branch.number ?? organization.number ?? '',
        district: branch.district ?? organization.district ?? '',
        city: branch.city ?? organization.city ?? '',
        cityCode: branch.cityCode ?? organization.cityCode ?? '',
        state: branch.state ?? organization.state ?? '',
        zipCode: branch.zipCode ?? organization.zipCode ?? '',
        phone: branch.phone ?? organization.phone,
      };
      const gaps = [
        ...realFiscalGaps({
        kind: input.kind,
        crt,
        issuerDocument: issuer.document,
        issuerName: issuer.name,
        stateRegistration: issuer.stateRegistration,
        street: issuer.street,
        number: issuer.number,
        district: issuer.district,
        city: issuer.city,
        cityCode: issuer.cityCode || null,
        state: issuer.state || null,
        zipCode: issuer.zipCode || null,
        cscId: branch.nfceCscId,
        cscToken: branch.nfceCscToken,
        customer: customer
          ? {
              document: customer.document,
              name: customer.name,
              street: customer.street,
              number: customer.number,
              district: customer.district,
              city: customer.city,
              cityCode: customer.cityCode,
              state: customer.state,
              zipCode: customer.zipCode,
            }
          : null,
        lines: lines.map((line) => ({
          name: line.name,
          ncm: line.ncm,
          cfop: line.cfop,
          pisCst: line.pisCst,
          cofinsCst: line.cofinsCst,
        })),
      }),
        ...(organization.ibsCbsEmission ? ibsCbsGaps(lines) : []),
        ...(input.kind === 'NFE'
          ? nfeOperationGaps({
              channel,
              carrierName: order.carrierName,
              interstate,
              customer: customer
                ? {
                    taxPayerType: customer.taxPayerType,
                    stateRegistration: customer.stateRegistration,
                  }
                : null,
              lines: lines.map((line) => ({
                icmsRate: line.icmsRate,
                icmsDestinationRate: line.icmsDestinationRate,
              })),
            })
          : []),
      ];
      if (gaps.length) {
        throw domainProblem(
          'FISCAL_DATA_MISSING',
          `Faltam dados para a nota real: ${gaps.join(', ')}`,
          HttpStatus.UNPROCESSABLE_ENTITY,
        );
      }
      const number = await nextFiscalNumber(
        tx,
        principal.organizationId,
        branch.id,
        input.kind,
        series,
      );
      const total = lines.reduce(
        (sum, line) => sum.plus(line.taxSnapshot.lineTotal),
        new Decimal(0),
      );
      let signedXml = '';
      let pfx = Buffer.alloc(0);
      let password = '';
      try {
        const built = buildRealNote({
          kind: input.kind,
          environment: branch.fiscalEnvironment === 'PRODUCTION' ? 'PRODUCTION' : 'HOMOLOGATION',
          series,
          number,
          crt: crt!,
          nature: 'Venda de mercadoria',
          issuer,
          customer: customer
            ? {
                document: customer.document ?? '',
                name: customer.name,
                stateRegistration: customer.stateRegistration,
                street: customer.street ?? '',
                number: customer.number ?? '',
                district: customer.district ?? '',
                city: customer.city ?? '',
                cityCode: customer.cityCode ?? '',
                state: customer.state ?? '',
                zipCode: customer.zipCode ?? '',
                phone: customer.phone,
                taxPayerType: customer.taxPayerType,
              }
            : null,
          interstate,
          lines: lines.map((line) => ({
            code: line.sku,
            name: line.name,
            ncm: line.ncm ?? '',
            cfop: line.cfop ?? '',
            unit: line.unit,
            quantity: line.quantity.toFixed(4),
            unitPrice: line.unitPrice,
            lineTotal: line.taxSnapshot.lineTotal.toFixed(2),
            originCode: line.originCode,
            icmsCst: line.icmsCst,
            icmsCsosn: line.icmsCsosn,
            icmsRate: line.icmsRate,
            pisCst: line.pisCst,
            pisRate: line.pisRate,
            cofinsCst: line.cofinsCst,
            cofinsRate: line.cofinsRate,
            ibsCbs: organization.ibsCbsEmission ? ibsCbsXmlLine(line.ibsCbs) : null,
          })),
          total: total.toFixed(2),
          cscId: branch.nfceCscId,
          cscToken: branch.nfceCscToken,
        });
        const pfxBase64 = openSecret(certificate.pfxSealed);
        password = openSecret(certificate.passwordSealed);
        signedXml = signNote(built.note, pfxBase64, password);
        pfx = Buffer.from(pfxBase64, 'base64');
        const [queued] = await tx
          .update(fiscalDocuments)
          .set({
            number,
            accessKey: built.note.accessKey,
            signedXml,
            payload: {
              orderNumber: order.number,
              customerDocument: customer?.document ?? null,
              sandbox: false,
              contingency: input.contingency === true,
              note: input.contingency
                ? 'NFC-e assinada em contingência offline. Ainda não foi enviada à SEFAZ.'
                : 'XML assinado aguardando a resposta da SEFAZ.',
            },
            updatedAt: new Date(),
          })
          .where(eq(fiscalDocuments.id, document!.id))
          .returning();
        if (input.contingency) {
          await tx
            .update(salesOrders)
            .set({ fiscalStatus: 'PENDING', updatedAt: new Date() })
            .where(eq(salesOrders.id, order.id));
          return { document: { ...queued!, idempotent: false }, transmission: null };
        }
        return {
          document: { ...queued!, idempotent: false },
          transmission: {
            state: issuer.state,
            model: input.kind === 'NFCE' ? ('65' as const) : ('55' as const),
            environment: built.note.environment,
            signedXml,
            pfx,
            password,
          },
        };
      } catch (error) {
        throw domainProblem(
          'FISCAL_DATA_MISSING',
          error instanceof Error ? error.message : 'Não foi possível montar a nota',
          HttpStatus.UNPROCESSABLE_ENTITY,
        );
      }
    }

    if (organization.ibsCbsEmission) {
      const missing = ibsCbsGaps(lines);
      if (missing.length) {
        throw domainProblem(
          'FISCAL_DATA_MISSING',
          `Faltam dados para a nota real: ${missing.join(', ')}`,
          HttpStatus.UNPROCESSABLE_ENTITY,
        );
      }
    }

    if (input.contingency) {
      const number = await nextFiscalNumber(tx, principal.organizationId, branch.id, input.kind, series);
      const [offline] = await tx
        .update(fiscalDocuments)
        .set({
          number,
          accessKey: sandboxAccessKey({
            state: branch.state ?? organization.state,
            document: branch.document ?? organization.document,
            series,
            number,
            model: '65',
          }),
          payload: {
            orderNumber: order.number,
            customerDocument: customer?.document ?? null,
            sandbox: true,
            contingency: true,
            note: 'NFC-e em contingência offline. A venda está paga e a nota ainda não foi enviada à SEFAZ.',
          },
          updatedAt: new Date(),
        })
        .where(eq(fiscalDocuments.id, document!.id))
        .returning();
      await tx
        .update(salesOrders)
        .set({ fiscalStatus: 'PENDING', updatedAt: new Date() })
        .where(eq(salesOrders.id, order.id));
      return { document: { ...offline!, idempotent: false }, transmission: null };
    }

    const provider = environment().FISCAL_PROVIDER;
    if (provider !== 'sandbox' || branch.fiscalEnvironment !== 'HOMOLOGATION') {
      if (order.fiscalStatus === 'NONE' || order.fiscalStatus === 'REJECTED') {
        await tx
          .update(salesOrders)
          .set({ fiscalStatus: 'PENDING', updatedAt: new Date() })
          .where(eq(salesOrders.id, order.id));
      }
      return {
        document: {
          ...document!,
          status: 'QUEUED',
          code: FISCAL_PROVIDER_NOT_CONFIGURED,
          idempotent: false,
        },
        transmission: null,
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
        accessKey: sandboxAccessKey({
          state: branch.state ?? organization.state,
          document: branch.document ?? organization.document,
          series,
          number,
          model: input.kind === 'NFCE' ? '65' : '55',
        }),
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
    return { document: { ...authorizedDocument!, idempotent: false }, transmission: null };
  }

  private async issueReturnIn(
    tx: AppTransaction,
    principal: AuthenticatedUser,
    input: IssueReturnFiscalDocumentRequest,
  ) {
    const existing = await tx.query.fiscalDocuments.findFirst({
      where: and(
        eq(fiscalDocuments.organizationId, principal.organizationId),
        eq(fiscalDocuments.idempotencyKey, input.idempotencyKey),
      ),
    });
    if (existing) return { document: { ...existing, idempotent: true }, transmission: null };

    const open = await tx.query.fiscalDocuments.findFirst({
      where: and(
        eq(fiscalDocuments.organizationId, principal.organizationId),
        input.salesReturnId
          ? eq(fiscalDocuments.salesReturnId, input.salesReturnId)
          : eq(fiscalDocuments.purchaseReturnId, input.purchaseReturnId!),
        ne(fiscalDocuments.status, 'CANCELED'),
        ne(fiscalDocuments.status, 'REJECTED'),
      ),
    });
    if (open) return { document: { ...open, idempotent: true }, transmission: null };

    const organization = await tx.query.organizations.findFirst({
      where: eq(organizations.id, principal.organizationId),
    });
    if (!organization) throw new DomainError('Organization not found', HttpStatus.NOT_FOUND);

    const sale = Boolean(input.salesReturnId);
    const salesReturn = sale
      ? await tx.query.salesReturns.findFirst({
          where: and(
            eq(salesReturns.organizationId, principal.organizationId),
            eq(salesReturns.id, input.salesReturnId!),
          ),
        })
      : null;
    const purchaseReturn = sale
      ? null
      : await tx.query.purchaseReturns.findFirst({
          where: and(
            eq(purchaseReturns.organizationId, principal.organizationId),
            eq(purchaseReturns.id, input.purchaseReturnId!),
          ),
        });
    const source = salesReturn ?? purchaseReturn;
    if (!source) throw new DomainError('Return not found', HttpStatus.NOT_FOUND);
    if (source.status !== 'CONFIRMED') {
      throw domainProblem(
        'FISCAL_RETURN_STATUS',
        'Confirme a devolução antes de emitir a nota.',
        HttpStatus.CONFLICT,
      );
    }

    const order = salesReturn
      ? await tx.query.salesOrders.findFirst({
          where: and(
            eq(salesOrders.organizationId, principal.organizationId),
            eq(salesOrders.id, salesReturn.salesOrderId),
          ),
        })
      : null;
    const purchase = purchaseReturn
      ? await tx.query.purchaseOrders.findFirst({
          where: and(
            eq(purchaseOrders.organizationId, principal.organizationId),
            eq(purchaseOrders.id, purchaseReturn.purchaseOrderId),
          ),
        })
      : null;
    const warehouse = await tx.query.warehouses.findFirst({
      where: and(
        eq(warehouses.organizationId, principal.organizationId),
        eq(warehouses.id, source.warehouseId),
      ),
    });
    const branchId = order?.branchId ?? warehouse?.branchId;
    if (!branchId) throw new DomainError('Return has no branch', HttpStatus.CONFLICT);
    const branch = await tx.query.branches.findFirst({
      where: and(eq(branches.organizationId, principal.organizationId), eq(branches.id, branchId)),
    });
    if (!branch) throw new DomainError('Branch not found', HttpStatus.NOT_FOUND);

    const customer = order?.customerId
      ? await tx.query.customers.findFirst({
          where: and(eq(customers.organizationId, principal.organizationId), eq(customers.id, order.customerId)),
        })
      : null;
    const supplier = purchase
      ? await tx.query.suppliers.findFirst({
          where: and(eq(suppliers.organizationId, principal.organizationId), eq(suppliers.id, purchase.supplierId)),
        })
      : null;
    const party = customer ?? supplier;
    const interstate = statesAreInterstate(branch.state ?? organization.state, party?.state);
    if (interstate == null) {
      throw domainProblem(
        'FISCAL_DATA_MISSING',
        'Falta a UF da empresa ou da outra parte para definir o CFOP da devolução.',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
    const rule = returnNoteRule(sale ? 'SALE' : 'PURCHASE', interstate);

    let referencedAccessKey = purchase?.nfeAccessKey ?? '';
    if (salesReturn && order) {
      const originals = await tx
        .select({ id: fiscalDocuments.id, accessKey: fiscalDocuments.accessKey })
        .from(fiscalDocuments)
        .where(
          and(
            eq(fiscalDocuments.organizationId, principal.organizationId),
            eq(fiscalDocuments.salesOrderId, order.id),
            eq(fiscalDocuments.purpose, 'SALE'),
            eq(fiscalDocuments.status, 'AUTHORIZED'),
          ),
        )
        .orderBy(desc(fiscalDocuments.authorizedAt));
      const originalItems = originals.length
        ? await tx
            .select({
              fiscalDocumentId: fiscalDocumentItems.fiscalDocumentId,
              productId: fiscalDocumentItems.productId,
              quantity: fiscalDocumentItems.quantity,
            })
            .from(fiscalDocumentItems)
            .where(
              and(
                eq(fiscalDocumentItems.organizationId, principal.organizationId),
                inArray(
                  fiscalDocumentItems.fiscalDocumentId,
                  originals.map((document) => document.id),
                ),
              ),
            )
        : [];
      const returned = await tx
        .select({ productId: salesReturnItems.productId, quantity: salesReturnItems.quantity })
        .from(salesReturnItems)
        .where(
          and(
            eq(salesReturnItems.organizationId, principal.organizationId),
            eq(salesReturnItems.salesReturnId, salesReturn.id),
          ),
        );
      const reference = selectReturnReference(
        originals.map((document) => ({
          id: document.id,
          accessKey: document.accessKey,
          items: originalItems
            .filter((item) => item.fiscalDocumentId === document.id)
            .map((item) => ({ productId: item.productId, quantity: item.quantity })),
        })),
        returned,
      );
      if ('error' in reference) {
        throw domainProblem('FISCAL_REFERENCE', reference.error, HttpStatus.CONFLICT);
      }
      referencedAccessKey = reference.accessKey;
    }
    if (!/^\d{44}$/.test(referencedAccessKey)) {
      throw domainProblem(
        'FISCAL_REFERENCE',
        'A compra não tem a chave da NF-e do fornecedor.',
        HttpStatus.CONFLICT,
      );
    }

    const returnedLines = salesReturn
      ? await tx
          .select({
            productId: salesReturnItems.productId,
            quantity: salesReturnItems.quantity,
            unitPrice: salesReturnItems.unitPrice,
            name: products.name,
            sku: products.sku,
            unit: products.unit,
            originCode: products.originCode,
            ncm: products.ncm,
            icmsCst: products.icmsCst,
            icmsCsosn: products.icmsCsosn,
            pisCst: products.pisCst,
            cofinsCst: products.cofinsCst,
            icmsRate: products.icmsRate,
            pisRate: products.pisRate,
            cofinsRate: products.cofinsRate,
            ibsCbsCst: products.ibsCbsCst,
            cClassTrib: products.cClassTrib,
          })
          .from(salesReturnItems)
          .innerJoin(
            products,
            and(
              eq(products.organizationId, salesReturnItems.organizationId),
              eq(products.id, salesReturnItems.productId),
            ),
          )
          .where(
            and(
              eq(salesReturnItems.organizationId, principal.organizationId),
              eq(salesReturnItems.salesReturnId, salesReturn.id),
            ),
          )
      : await tx
          .select({
            productId: purchaseReturnItems.productId,
            quantity: purchaseReturnItems.quantity,
            unitPrice: purchaseReturnItems.unitCost,
            name: products.name,
            sku: products.sku,
            unit: products.unit,
            originCode: products.originCode,
            ncm: products.ncm,
            icmsCst: products.icmsCst,
            icmsCsosn: products.icmsCsosn,
            pisCst: products.pisCst,
            cofinsCst: products.cofinsCst,
            icmsRate: products.icmsRate,
            pisRate: products.pisRate,
            cofinsRate: products.cofinsRate,
            ibsCbsCst: products.ibsCbsCst,
            cClassTrib: products.cClassTrib,
          })
          .from(purchaseReturnItems)
          .innerJoin(
            products,
            and(
              eq(products.organizationId, purchaseReturnItems.organizationId),
              eq(products.id, purchaseReturnItems.productId),
            ),
          )
          .where(
            and(
              eq(purchaseReturnItems.organizationId, principal.organizationId),
              eq(purchaseReturnItems.purchaseReturnId, purchaseReturn!.id),
            ),
          );
    if (!returnedLines.length) {
      throw domainProblem('FISCAL_NOTHING_TO_ISSUE', 'A devolução não tem itens.', HttpStatus.CONFLICT);
    }

    const lines = returnedLines.map((line) => {
      const quantity = toDecimal(line.quantity);
      const taxSnapshot = calculateTaxSnapshot({
        quantity,
        unitPrice: line.unitPrice,
        icmsRate: line.icmsRate,
        pisRate: line.pisRate,
        cofinsRate: line.cofinsRate,
      });
      const ibsCbs = assessIbsCbsLine({
        enabled: organization.ibsCbsEmission,
        year: new Date().getFullYear(),
        crt: crtFromRegime(branch.crt, organization.taxRegime),
        code: line.sku,
        name: line.name,
        ncm: line.ncm,
        cfop: rule.cfop,
        unit: line.unit,
        quantity: quantity.toFixed(4),
        unitPrice: line.unitPrice,
        lineTotal: taxSnapshot.lineTotal,
        originCode: line.originCode,
        icmsCst: line.icmsCst,
        icmsCsosn: line.icmsCsosn,
        icmsRate: line.icmsRate,
        pisCst: line.pisCst,
        pisRate: line.pisRate,
        cofinsCst: line.cofinsCst,
        cofinsRate: line.cofinsRate,
        ibsCbsCst: line.ibsCbsCst,
        cClassTrib: line.cClassTrib,
      });
      return { ...line, quantity, cfop: rule.cfop, taxSnapshot, ibsCbs };
    });

    const certificate = await tx.query.fiscalCertificates.findFirst({
      where: and(
        eq(fiscalCertificates.organizationId, principal.organizationId),
        eq(fiscalCertificates.branchId, branch.id),
      ),
    });
    const sandbox =
      !certificate &&
      environment().FISCAL_PROVIDER === 'sandbox' &&
      branch.fiscalEnvironment === 'HOMOLOGATION';
    const stood = sandbox
      ? applySandboxStandIn({
          kind: 'NFE',
          organizationDocument: organization.document,
          branchState: branch.state,
          branchCity: branch.city,
          customerDocument: party?.document ?? null,
          interstate,
          lines: lines.map((line) => ({ ncm: line.ncm, cfop: line.cfop, name: line.name })),
        })
      : null;
    if (stood) {
      lines.forEach((line, index) => {
        line.ncm = stood.lines[index]?.ncm ?? line.ncm;
        line.cfop = rule.cfop;
      });
    }
    assertFiscalTransition('DRAFT', 'VALIDATED');
    assertFiscalData({
      kind: 'NFE',
      organizationDocument: stood?.organizationDocument ?? organization.document,
      branchState: stood?.branchState ?? branch.state,
      branchCity: stood?.branchCity ?? branch.city,
      customerDocument: stood?.customerDocument ?? party?.document,
      lines: lines.map((line) => ({ ncm: line.ncm, cfop: line.cfop, name: line.name })),
    });
    assertFiscalTransition('VALIDATED', 'QUEUED');

    const series = branch.nfeSeries;
    const taxBaseTotal = lines.reduce((sum, line) => sum.plus(line.taxSnapshot.taxBase), new Decimal(0));
    const taxTotal = (field: 'icmsAmount' | 'pisAmount' | 'cofinsAmount') => {
      const configured = lines.filter((line) => line.taxSnapshot[field] != null);
      if (!configured.length) return null;
      return configured
        .reduce((sum, line) => sum.plus(line.taxSnapshot[field]!), new Decimal(0))
        .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    };
    const readyIbs = lines.filter((line) => line.ibsCbs.status === 'ready');
    const sumIbs = (pick: (item: IbsCbsCalculation) => string | null) =>
      readyIbs.length
        ? readyIbs.reduce((sum, line) => sum.plus(pick(line.ibsCbs) ?? 0), new Decimal(0)).toFixed(2)
        : null;
    const purpose = sale ? 'SALE_RETURN' : 'PURCHASE_RETURN';
    const [document] = await tx
      .insert(fiscalDocuments)
      .values({
        organizationId: principal.organizationId,
        branchId: branch.id,
        salesOrderId: order?.id ?? null,
        purpose,
        referencedAccessKey,
        salesReturnId: salesReturn?.id ?? null,
        purchaseReturnId: purchaseReturn?.id ?? null,
        kind: 'NFE',
        status: 'QUEUED',
        environment: branch.fiscalEnvironment,
        series,
        payload: {
          orderNumber: order?.number ?? purchase?.number ?? source.number,
          returnNumber: source.number,
          nature: rule.nature,
          cfop: rule.cfop,
          referencedAccessKey,
          sandbox,
        },
        taxBaseTotal: taxBaseTotal.toFixed(2),
        icmsTotal: taxTotal('icmsAmount')?.toFixed(2) ?? null,
        pisTotal: taxTotal('pisAmount')?.toFixed(2) ?? null,
        cofinsTotal: taxTotal('cofinsAmount')?.toFixed(2) ?? null,
        ibsCbsBaseTotal: sumIbs((item) => item.base),
        ibsUfTotal: sumIbs((item) => item.ibsUfAmount),
        ibsMunTotal: sumIbs((item) => item.ibsMunAmount),
        cbsTotal: sumIbs((item) => item.cbsAmount),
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
        ibsCbsCst: line.ibsCbs.cst,
        cClassTrib: line.ibsCbs.cClassTrib,
        ibsCbsBase: line.ibsCbs.base,
        ibsUfRate: line.ibsCbs.ibsUfRate,
        ibsUfAmount: line.ibsCbs.ibsUfAmount,
        ibsMunRate: line.ibsCbs.ibsMunRate,
        ibsMunAmount: line.ibsCbs.ibsMunAmount,
        cbsRate: line.ibsCbs.cbsRate,
        cbsAmount: line.ibsCbs.cbsAmount,
      })),
    );

    const noteCustomer = party
      ? {
          document: party.document ?? '',
          name: party.name,
          stateRegistration: party.stateRegistration,
          street: party.street ?? '',
          number: party.number ?? '',
          district: party.district ?? '',
          city: party.city ?? '',
          cityCode: 'cityCode' in party && typeof party.cityCode === 'string' ? party.cityCode : '',
          state: party.state ?? '',
          zipCode: party.zipCode ?? '',
          phone: party.phone,
          taxPayerType: party.taxPayerType,
        }
      : null;

    if (certificate) {
      if (certificate.keyMode === 'HARDWARE') {
        throw domainProblem(
          'FISCAL_CERTIFICATE_HARDWARE',
          hardwareCertificateMessage(certificate.kind),
          HttpStatus.UNPROCESSABLE_ENTITY,
        );
      }
      const crt = crtFromRegime(branch.crt, organization.taxRegime);
      const issuer = {
        document: branch.document ?? organization.document ?? '',
        name: organization.name,
        stateRegistration: branch.stateRegistration ?? organization.stateRegistration,
        street: branch.street ?? organization.street ?? '',
        number: branch.number ?? organization.number ?? '',
        district: branch.district ?? organization.district ?? '',
        city: branch.city ?? organization.city ?? '',
        cityCode: branch.cityCode ?? organization.cityCode ?? '',
        state: branch.state ?? organization.state ?? '',
        zipCode: branch.zipCode ?? organization.zipCode ?? '',
        phone: branch.phone ?? organization.phone,
      };
      const gaps = [
        ...realFiscalGaps({
          kind: 'NFE',
          crt,
          issuerDocument: issuer.document,
          issuerName: issuer.name,
          stateRegistration: issuer.stateRegistration,
          street: issuer.street,
          number: issuer.number,
          district: issuer.district,
          city: issuer.city,
          cityCode: issuer.cityCode || null,
          state: issuer.state || null,
          zipCode: issuer.zipCode || null,
          cscId: null,
          cscToken: null,
          customer: noteCustomer,
          lines: lines.map((line) => ({
            name: line.name,
            ncm: line.ncm,
            cfop: line.cfop,
            pisCst: line.pisCst,
            cofinsCst: line.cofinsCst,
          })),
        }),
        ...(organization.ibsCbsEmission ? ibsCbsGaps(lines) : []),
      ];
      if (gaps.length) {
        throw domainProblem(
          'FISCAL_DATA_MISSING',
          `Faltam dados para a nota real: ${gaps.join(', ')}`,
          HttpStatus.UNPROCESSABLE_ENTITY,
        );
      }
      const number = await nextFiscalNumber(tx, principal.organizationId, branch.id, 'NFE', series);
      const total = lines.reduce((sum, line) => sum.plus(line.taxSnapshot.lineTotal), new Decimal(0));
      try {
        const built = buildRealNote({
          kind: 'NFE',
          environment: branch.fiscalEnvironment === 'PRODUCTION' ? 'PRODUCTION' : 'HOMOLOGATION',
          series,
          number,
          crt: crt!,
          nature: rule.nature,
          purpose,
          referencedAccessKey,
          issuer,
          customer: noteCustomer,
          interstate,
          lines: lines.map((line) => ({
            code: line.sku,
            name: line.name,
            ncm: line.ncm ?? '',
            cfop: line.cfop,
            unit: line.unit,
            quantity: line.quantity.toFixed(4),
            unitPrice: line.unitPrice,
            lineTotal: line.taxSnapshot.lineTotal.toFixed(2),
            originCode: line.originCode,
            icmsCst: line.icmsCst,
            icmsCsosn: line.icmsCsosn,
            icmsRate: line.icmsRate,
            pisCst: line.pisCst,
            pisRate: line.pisRate,
            cofinsCst: line.cofinsCst,
            cofinsRate: line.cofinsRate,
            ibsCbs: organization.ibsCbsEmission ? ibsCbsXmlLine(line.ibsCbs) : null,
          })),
          total: total.toFixed(2),
          cscId: null,
          cscToken: null,
        });
        const pfxBase64 = openSecret(certificate.pfxSealed);
        const password = openSecret(certificate.passwordSealed);
        const signedXml = signNote(built.note, pfxBase64, password);
        const [queued] = await tx
          .update(fiscalDocuments)
          .set({
            number,
            accessKey: built.note.accessKey,
            signedXml,
            updatedAt: new Date(),
          })
          .where(eq(fiscalDocuments.id, document!.id))
          .returning();
        return {
          document: { ...queued!, idempotent: false },
          transmission: {
            state: issuer.state,
            model: '55' as const,
            environment: built.note.environment,
            signedXml,
            pfx: Buffer.from(pfxBase64, 'base64'),
            password,
          },
        };
      } catch (error) {
        throw domainProblem(
          'FISCAL_DATA_MISSING',
          error instanceof Error ? error.message : 'Não foi possível montar a nota',
          HttpStatus.UNPROCESSABLE_ENTITY,
        );
      }
    }

    if (organization.ibsCbsEmission) {
      const missing = ibsCbsGaps(lines);
      if (missing.length) {
        throw domainProblem(
          'FISCAL_DATA_MISSING',
          `Faltam dados para a nota real: ${missing.join(', ')}`,
          HttpStatus.UNPROCESSABLE_ENTITY,
        );
      }
    }

    if (!sandbox) {
      return {
        document: { ...document!, status: 'QUEUED', code: FISCAL_PROVIDER_NOT_CONFIGURED, idempotent: false },
        transmission: null,
      };
    }

    assertFiscalTransition('QUEUED', 'SUBMITTED');
    assertFiscalTransition('SUBMITTED', 'AUTHORIZED');
    const number = await nextFiscalNumber(tx, principal.organizationId, branch.id, 'NFE', series);
    const [authorizedDocument] = await tx
      .update(fiscalDocuments)
      .set({
        status: 'AUTHORIZED',
        number,
        accessKey: sandboxAccessKey({
          state: branch.state ?? organization.state,
          document: stood?.organizationDocument ?? branch.document ?? organization.document,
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
      this.audit.event({
        organizationId: principal.organizationId,
        actorUserId: principal.userId,
        action: 'fiscal_document.authorized',
        entityType: 'fiscal_document',
        entityId: document!.id,
        payload: { protocol: sandboxProtocol(document!.id), purpose, referencedAccessKey, sandbox: true },
      }),
    );
    return { document: { ...authorizedDocument!, idempotent: false }, transmission: null };
  }

  private async cancelIn(tx: AppTransaction, principal: AuthenticatedUser, documentId: string) {
    const document = await tx.query.fiscalDocuments.findFirst({
      where: and(
        eq(fiscalDocuments.organizationId, principal.organizationId),
        eq(fiscalDocuments.id, documentId),
      ),
    });
    if (!document) throw new DomainError('Fiscal document not found', HttpStatus.NOT_FOUND);
    if (document.status === 'CANCELED') {
      return { document: { ...document, idempotent: true }, transmission: null };
    }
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
    const real =
      Boolean(document.accessKey) &&
      Boolean(document.providerProtocol) &&
      !document.providerProtocol!.startsWith('SANDBOX');
    if (real) {
      const stored = await tx.query.fiscalCertificates.findFirst({
        where: and(
          eq(fiscalCertificates.organizationId, principal.organizationId),
          eq(fiscalCertificates.branchId, document.branchId),
        ),
      });
      const organization = await tx.query.organizations.findFirst({
        where: eq(organizations.id, principal.organizationId),
      });
      if (!stored || !organization || !branch?.state) {
        throw domainProblem(
          'FISCAL_SEFAZ',
          'O certificado desta filial não está mais disponível para cancelar na SEFAZ',
          HttpStatus.CONFLICT,
        );
      }
      if (stored.keyMode === 'HARDWARE') {
        throw domainProblem(
          'FISCAL_CERTIFICATE_HARDWARE',
          hardwareCertificateMessage(stored.kind),
          HttpStatus.UNPROCESSABLE_ENTITY,
        );
      }
      const pfxBase64 = openSecret(stored.pfxSealed);
      const password = openSecret(stored.passwordSealed);
      const eventXml = signedCancel({
        accessKey: document.accessKey!,
        protocol: document.providerProtocol!,
        cnpj: branch.document ?? organization.document ?? '',
        state: branch.state,
        environment: document.environment === 'PRODUCTION' ? 'PRODUCTION' : 'HOMOLOGATION',
        pfxBase64,
        password,
      });
      return {
        document,
        transmission: {
          state: branch.state,
          model: document.kind === 'NFCE' ? ('65' as const) : ('55' as const),
          environment: document.environment === 'PRODUCTION' ? ('PRODUCTION' as const) : ('HOMOLOGATION' as const),
          eventXml,
          pfx: Buffer.from(pfxBase64, 'base64'),
          password,
        },
      };
    }
    const [canceled] = await tx
      .update(fiscalDocuments)
      .set({ status: 'CANCELED', canceledAt: new Date(), updatedAt: new Date() })
      .where(eq(fiscalDocuments.id, document.id))
      .returning();
    await refreshOrderFiscalStatus(tx, principal.organizationId, document.salesOrderId);
    return { document: { ...canceled!, idempotent: false }, transmission: null };
  }

  private async draftMirror(
    organizationId: string,
    salesOrderId: string,
  ): Promise<{ model: DanfeModel; gaps: string[] }> {
    const order = await this.database.db.query.salesOrders.findFirst({
      where: and(eq(salesOrders.organizationId, organizationId), eq(salesOrders.id, salesOrderId)),
    });
    if (!order) throw new DomainError('Sales order not found', HttpStatus.NOT_FOUND);
    if (!INVOICEABLE.includes(order.status as (typeof INVOICEABLE)[number])) {
      throw domainProblem('FISCAL_ORDER_STATUS', 'Só uma venda confirmada pode ter espelho.', HttpStatus.CONFLICT);
    }
    const warehouse = await this.database.db.query.warehouses.findFirst({
      where: and(eq(warehouses.organizationId, organizationId), eq(warehouses.id, order.warehouseId)),
    });
    const branchId = order.branchId ?? warehouse?.branchId;
    if (!branchId) throw new DomainError('Sale has no branch', HttpStatus.CONFLICT);
    const [organization, branch] = await Promise.all([
      this.database.db.query.organizations.findFirst({ where: eq(organizations.id, organizationId) }),
      this.database.db.query.branches.findFirst({
        where: and(eq(branches.organizationId, organizationId), eq(branches.id, branchId)),
      }),
    ]);
    if (!organization || !branch) throw new DomainError('Branch not found', HttpStatus.NOT_FOUND);
    const customer = order.customerId
      ? await this.database.db.query.customers.findFirst({
          where: and(eq(customers.organizationId, organizationId), eq(customers.id, order.customerId)),
        })
      : null;
    const orderLines = await this.database.db
      .select({
        productId: salesOrderItems.productId,
        quantity: salesOrderItems.quantity,
        unitPrice: salesOrderItems.unitPrice,
        code: products.sku,
        name: products.name,
        unit: products.unit,
        ncm: products.ncm,
        cfopInternal: products.cfopInternal,
        cfopInterstate: products.cfopInterstate,
        icmsCst: products.icmsCst,
        icmsCsosn: products.icmsCsosn,
        pisCst: products.pisCst,
        cofinsCst: products.cofinsCst,
        icmsRate: products.icmsRate,
        icmsDestinationRate: products.icmsDestinationRate,
        pisRate: products.pisRate,
        cofinsRate: products.cofinsRate,
        ibsCbsCst: products.ibsCbsCst,
        cClassTrib: products.cClassTrib,
      })
      .from(salesOrderItems)
      .innerJoin(
        products,
        and(eq(products.organizationId, salesOrderItems.organizationId), eq(products.id, salesOrderItems.productId)),
      )
      .where(and(eq(salesOrderItems.organizationId, organizationId), eq(salesOrderItems.salesOrderId, order.id)));
    const authorizedDocs = await this.database.db
      .select({ id: fiscalDocuments.id })
      .from(fiscalDocuments)
      .where(
        and(
          eq(fiscalDocuments.organizationId, organizationId),
          eq(fiscalDocuments.salesOrderId, order.id),
          eq(fiscalDocuments.purpose, 'SALE'),
          eq(fiscalDocuments.status, 'AUTHORIZED'),
        ),
      );
    const authorizedItems = authorizedDocs.length
      ? await this.database.db
          .select({ productId: fiscalDocumentItems.productId, quantity: fiscalDocumentItems.quantity })
          .from(fiscalDocumentItems)
          .where(
            and(
              eq(fiscalDocumentItems.organizationId, organizationId),
              inArray(
                fiscalDocumentItems.fiscalDocumentId,
                authorizedDocs.map((document) => document.id),
              ),
            ),
          )
      : [];
    const authorized = new Map<string, Decimal>();
    for (const item of authorizedItems) {
      authorized.set(item.productId, (authorized.get(item.productId) ?? new Decimal(0)).plus(item.quantity));
    }
    const interstate = Boolean(customer?.state && branch.state && customer.state !== branch.state);
    const lines = orderLines
      .map((line) => {
        const quantity = toDecimal(line.quantity).minus(authorized.get(line.productId) ?? 0);
        const tax = calculateTaxSnapshot({
          quantity,
          unitPrice: line.unitPrice,
          icmsRate: line.icmsRate,
          pisRate: line.pisRate,
          cofinsRate: line.cofinsRate,
        });
        const cfop = interstate ? line.cfopInterstate : line.cfopInternal;
        const ibsCbs = assessIbsCbsLine({
          enabled: organization.ibsCbsEmission,
          year: new Date().getFullYear(),
          crt: crtFromRegime(branch.crt, organization.taxRegime),
          code: line.code,
          name: line.name,
          ncm: line.ncm,
          cfop,
          unit: line.unit,
          quantity: quantity.toFixed(4),
          unitPrice: line.unitPrice,
          lineTotal: tax.lineTotal,
          originCode: null,
          icmsCst: line.icmsCst,
          icmsCsosn: line.icmsCsosn,
          icmsRate: line.icmsRate,
          pisCst: line.pisCst,
          pisRate: line.pisRate,
          cofinsCst: line.cofinsCst,
          cofinsRate: line.cofinsRate,
          ibsCbsCst: line.ibsCbsCst,
          cClassTrib: line.cClassTrib,
        });
        return { ...line, quantity, cfop, tax, ibsCbs };
      })
      .filter((line) => line.quantity.greaterThan(0));
    if (!lines.length) {
      throw domainProblem('FISCAL_NOTHING_TO_ISSUE', 'Não há quantidade pendente para espelhar.', HttpStatus.CONFLICT);
    }
    const titles = await this.database.db
      .select({ installment: receivables.installment, amount: receivables.amount, dueDate: receivables.dueDate })
      .from(receivables)
      .where(and(eq(receivables.organizationId, organizationId), eq(receivables.salesOrderId, order.id)));
    const productTotal = lines.reduce((sum, line) => sum.plus(line.tax.lineTotal), new Decimal(0));
    const icmsLines = lines.filter((line) => line.tax.icmsAmount != null);
    const gaps = [
      ...realFiscalGaps({
      kind: 'NFE',
      crt: crtFromRegime(branch.crt, organization.taxRegime),
      issuerDocument: branch.document ?? organization.document,
      issuerName: organization.name,
      stateRegistration: branch.stateRegistration ?? organization.stateRegistration,
      street: branch.street ?? organization.street,
      number: branch.number ?? organization.number,
      district: branch.district ?? organization.district,
      city: branch.city ?? organization.city,
      cityCode: branch.cityCode ?? organization.cityCode,
      state: branch.state ?? organization.state,
      zipCode: branch.zipCode ?? organization.zipCode,
      cscId: branch.nfceCscId,
      cscToken: branch.nfceCscToken,
      customer: customer
        ? {
            document: customer.document,
            name: customer.name,
            street: customer.street,
            number: customer.number,
            district: customer.district,
            city: customer.city,
            cityCode: customer.cityCode,
            state: customer.state,
            zipCode: customer.zipCode,
          }
        : null,
      lines: lines.map((line) => ({
        name: line.name,
        ncm: line.ncm,
        cfop: line.cfop,
        pisCst: line.pisCst,
        cofinsCst: line.cofinsCst,
      })),
    }),
      ...(organization.ibsCbsEmission ? ibsCbsGaps(lines) : []),
    ];
    return {
      gaps,
      model: {
        issuer: {
          name: organization.name,
          document: branch.document ?? organization.document,
          stateRegistration: branch.stateRegistration ?? organization.stateRegistration,
          street: branch.street ?? organization.street,
          number: branch.number ?? organization.number,
          district: branch.district ?? organization.district,
          city: branch.city ?? organization.city,
          state: branch.state ?? organization.state,
          zipCode: branch.zipCode ?? organization.zipCode,
          phone: branch.phone ?? organization.phone,
        },
        recipient: customer
          ? {
              name: customer.name,
              document: customer.document,
              stateRegistration: customer.stateRegistration,
              street: customer.street,
              number: customer.number,
              district: customer.district,
              city: customer.city,
              state: customer.state,
              zipCode: customer.zipCode,
              phone: customer.phone,
            }
          : null,
        number: null,
        series: branch.nfeSeries,
        emittedAt: new Date(),
        operation: 'SAIDA',
        nature: 'Venda de mercadoria',
        accessKey: null,
        protocol: null,
        environment: branch.fiscalEnvironment === 'PRODUCTION' ? 'PRODUCTION' : 'HOMOLOGATION',
        authorized: false,
        testDocument: true,
        draft: true,
        orderNumber: order.number,
        carrierName: order.carrierName,
        freightAmount: order.freightAmount,
        productTotal: productTotal.toFixed(2),
        icmsBase: icmsLines.length
          ? icmsLines.reduce((sum, line) => sum.plus(line.tax.taxBase), new Decimal(0)).toFixed(2)
          : null,
        icmsAmount: icmsLines.length
          ? icmsLines.reduce((sum, line) => sum.plus(line.tax.icmsAmount!), new Decimal(0)).toFixed(2)
          : null,
        invoices: titles
          .sort((left, right) => left.installment - right.installment)
          .map((title) => ({
            number: `${order.number}/${title.installment}`,
            dueDate: title.dueDate.split('-').reverse().join('/'),
            amount: title.amount,
          })),
        items: lines.map((line) => ({
          code: line.code,
          name: line.name,
          ncm: line.ncm,
          cst: line.icmsCsosn ?? line.icmsCst,
          cfop: line.cfop,
          unit: line.unit,
          quantity: line.quantity.toFixed(4),
          unitPrice: line.unitPrice,
          lineTotal: line.tax.lineTotal.toFixed(2),
          icmsBase: line.tax.icmsAmount == null ? null : line.tax.taxBase.toFixed(2),
          icmsAmount: line.tax.icmsAmount?.toFixed(2) ?? null,
          icmsRate: line.tax.icmsRate?.toFixed(4) ?? null,
        })),
        extra: null,
      },
    };
  }

  private async nfceModel(organizationId: string, documentId: string): Promise<NfceReceipt> {
    const document = await this.database.db.query.fiscalDocuments.findFirst({
      where: and(eq(fiscalDocuments.organizationId, organizationId), eq(fiscalDocuments.id, documentId)),
    });
    if (!document || document.kind !== 'NFCE' || !document.salesOrderId) {
      throw new DomainError('Fiscal document not found', HttpStatus.NOT_FOUND);
    }
    const [organization, branch, order] = await Promise.all([
      this.database.db.query.organizations.findFirst({ where: eq(organizations.id, organizationId) }),
      this.database.db.query.branches.findFirst({
        where: and(eq(branches.organizationId, organizationId), eq(branches.id, document.branchId)),
      }),
      this.database.db.query.salesOrders.findFirst({
        where: and(eq(salesOrders.organizationId, organizationId), eq(salesOrders.id, document.salesOrderId)),
      }),
    ]);
    if (!organization || !order) throw new DomainError('Fiscal document not found', HttpStatus.NOT_FOUND);
    const customer = order.customerId
      ? await this.database.db.query.customers.findFirst({
          where: and(eq(customers.organizationId, organizationId), eq(customers.id, order.customerId)),
        })
      : null;
    const [lines, payments, discounts] = await Promise.all([
      this.database.db
        .select({
          code: products.sku,
          name: products.name,
          ean: products.barcode,
          unit: products.unit,
          quantity: fiscalDocumentItems.quantity,
          unitPrice: fiscalDocumentItems.unitPrice,
          lineTotal: fiscalDocumentItems.lineTotal,
        })
        .from(fiscalDocumentItems)
        .innerJoin(
          products,
          and(eq(products.organizationId, fiscalDocumentItems.organizationId), eq(products.id, fiscalDocumentItems.productId)),
        )
        .where(
          and(eq(fiscalDocumentItems.organizationId, organizationId), eq(fiscalDocumentItems.fiscalDocumentId, document.id)),
        ),
      this.database.db
        .select({ method: salePayments.method, amount: salePayments.amount })
        .from(salePayments)
        .where(and(eq(salePayments.organizationId, organizationId), eq(salePayments.salesOrderId, order.id))),
      this.database.db
        .select({ discount: salesOrderItems.discountAmount })
        .from(salesOrderItems)
        .where(and(eq(salesOrderItems.organizationId, organizationId), eq(salesOrderItems.salesOrderId, order.id))),
    ]);
    const productTotal = lines.reduce((sum, line) => sum.plus(line.lineTotal ?? 0), new Decimal(0));
    const itemQuantity = lines.reduce((sum, line) => sum.plus(line.quantity ?? 0), new Decimal(0));
    const discount = discounts.reduce((sum, line) => sum.plus(line.discount ?? 0), new Decimal(0));
    const environment = document.environment === 'PRODUCTION' ? 'PRODUCTION' : 'HOMOLOGATION';
    const state = branch?.state ?? organization.state;
    let consultUrl: string | null = null;
    let qrPayload: string | null = null;
    if (state) {
      try {
        consultUrl = qrCodeUrl(state, environment);
      } catch {
        consultUrl = null;
      }
    }
    if (
      state &&
      consultUrl &&
      document.accessKey &&
      /^\d{44}$/.test(document.accessKey) &&
      branch?.nfceCscId &&
      branch.nfceCscToken
    ) {
      try {
        qrPayload = nfceQrCode({
          state,
          environment,
          accessKey: document.accessKey,
          cscId: branch.nfceCscId,
          cscToken: branch.nfceCscToken,
        });
      } catch {
        qrPayload = null;
      }
    }
    const labels: Record<string, string> = {
      CASH: '01 - Dinheiro',
      PIX: '17 - PIX',
      CARD: 'Cartão',
      STORE_CREDIT: '05 - Crédito da loja',
    };
    const tendered = payments.reduce((sum, payment) => sum.plus(payment.amount ?? 0), new Decimal(0));
    const change = new Decimal(order.changeAmount || 0);
    const noteTotal = new Decimal(order.total || 0);
    const financed = Decimal.max(noteTotal.minus(Decimal.max(tendered.minus(change), 0)), 0);
    const listed = payments.map((payment) => ({
      label: labels[payment.method] ?? payment.method,
      amount: payment.amount,
    }));
    if (financed.gt(0)) listed.push({ label: 'A prazo', amount: financed.toFixed(2) });
    if (listed.length === 0) listed.push({ label: 'Não informado', amount: noteTotal.toFixed(2) });
    const taxParts = [document.icmsTotal, document.pisTotal, document.cofinsTotal];
    const taxTotal = taxParts.every((part) => part == null)
      ? null
      : taxParts.reduce((sum, part) => sum.plus(part ?? 0), new Decimal(0)).toFixed(2);
    return {
      issuer: {
        name: organization.name,
        document: branch?.document ?? organization.document,
        stateRegistration: branch?.stateRegistration ?? organization.stateRegistration,
        street: branch?.street ?? organization.street,
        number: branch?.number ?? organization.number,
        district: branch?.district ?? organization.district,
        city: branch?.city ?? organization.city,
        state,
        zipCode: branch?.zipCode ?? organization.zipCode,
        phone: branch?.phone ?? organization.phone,
      },
      consumer: customer ? { name: customer.name, document: customer.document } : null,
      number: document.number,
      series: document.series,
      emittedAt: document.authorizedAt ?? document.createdAt,
      accessKey: document.accessKey,
      protocol: document.providerProtocol,
      authorized: document.status === 'AUTHORIZED',
      contingency: (document.payload as { contingency?: boolean } | null)?.contingency === true,
      testDocument: document.environment !== 'PRODUCTION' || (document.providerProtocol ?? '').startsWith('SANDBOX'),
      consultUrl,
      qrPayload,
      items: lines.map((line) => ({
        code: line.code,
        name: line.name,
        ean: line.ean,
        unit: line.unit,
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        lineTotal: line.lineTotal ?? '0',
      })),
      itemQuantity: itemQuantity.toFixed(3),
      productTotal: productTotal.toFixed(2),
      discount: discount.toFixed(2),
      otherExpenses: order.freightAmount,
      total: noteTotal.toFixed(2),
      payments: listed,
      change: change.toFixed(2),
      taxTotal,
    };
  }

  private async danfeModel(organizationId: string, documentId: string): Promise<DanfeModel> {
    const document = await this.database.db.query.fiscalDocuments.findFirst({
      where: and(eq(fiscalDocuments.organizationId, organizationId), eq(fiscalDocuments.id, documentId)),
    });
    if (!document) throw new DomainError('Fiscal document not found', HttpStatus.NOT_FOUND);
    if (document.kind !== 'NFE') {
      throw domainProblem('FISCAL_DANFE', 'O PDF neste modelo é o DANFE da NF-e.', HttpStatus.CONFLICT);
    }
    const [organization, branch, order] = await Promise.all([
      this.database.db.query.organizations.findFirst({ where: eq(organizations.id, organizationId) }),
      this.database.db.query.branches.findFirst({
        where: and(eq(branches.organizationId, organizationId), eq(branches.id, document.branchId)),
      }),
      document.salesOrderId
        ? this.database.db.query.salesOrders.findFirst({
            where: and(eq(salesOrders.organizationId, organizationId), eq(salesOrders.id, document.salesOrderId)),
          })
        : Promise.resolve(null),
    ]);
    if (
      !organization ||
      (!order && document.purpose !== 'PURCHASE_RETURN' && document.purpose !== 'PURCHASE_ENTRY')
    ) {
      throw new DomainError('Fiscal document not found', HttpStatus.NOT_FOUND);
    }
    const purchaseReturn = document.purchaseReturnId
      ? await this.database.db.query.purchaseReturns.findFirst({
          where: and(
            eq(purchaseReturns.organizationId, organizationId),
            eq(purchaseReturns.id, document.purchaseReturnId),
          ),
        })
      : null;
    const purchase = document.purchaseOrderId
      ? await this.database.db.query.purchaseOrders.findFirst({
          where: and(
            eq(purchaseOrders.organizationId, organizationId),
            eq(purchaseOrders.id, document.purchaseOrderId),
          ),
        })
      : purchaseReturn
        ? await this.database.db.query.purchaseOrders.findFirst({
            where: and(
              eq(purchaseOrders.organizationId, organizationId),
              eq(purchaseOrders.id, purchaseReturn.purchaseOrderId),
            ),
          })
        : null;
    const supplier = purchase
      ? await this.database.db.query.suppliers.findFirst({
          where: and(eq(suppliers.organizationId, organizationId), eq(suppliers.id, purchase.supplierId)),
        })
      : null;
    const customer = order?.customerId
      ? await this.database.db.query.customers.findFirst({
          where: and(eq(customers.organizationId, organizationId), eq(customers.id, order.customerId)),
        })
      : null;
    const recipient = customer ?? supplier;
    const lines = await this.database.db
      .select({
        code: products.sku,
        name: products.name,
        unit: products.unit,
        ncm: fiscalDocumentItems.ncm,
        cst: fiscalDocumentItems.icmsCst,
        csosn: fiscalDocumentItems.icmsCsosn,
        cfop: fiscalDocumentItems.cfop,
        quantity: fiscalDocumentItems.quantity,
        unitPrice: fiscalDocumentItems.unitPrice,
        lineTotal: fiscalDocumentItems.lineTotal,
        icmsBase: fiscalDocumentItems.taxBase,
        icmsAmount: fiscalDocumentItems.icmsAmount,
        icmsRate: fiscalDocumentItems.icmsRate,
      })
      .from(fiscalDocumentItems)
      .innerJoin(
        products,
        and(eq(products.organizationId, fiscalDocumentItems.organizationId), eq(products.id, fiscalDocumentItems.productId)),
      )
      .where(
        and(
          eq(fiscalDocumentItems.organizationId, organizationId),
          eq(fiscalDocumentItems.fiscalDocumentId, document.id),
        ),
      );
    const titles = await this.database.db
      .select({
        installment: receivables.installment,
        amount: receivables.amount,
        dueDate: receivables.dueDate,
      })
      .from(receivables)
      .where(
        order
          ? and(eq(receivables.organizationId, organizationId), eq(receivables.salesOrderId, order.id))
          : sql`false`,
      );
    const payload = document.payload as { orderNumber?: string; note?: string; nature?: string };
    const productTotal = lines.reduce((sum, line) => sum.plus(line.lineTotal ?? 0), new Decimal(0)).toFixed(2);
    const testDocument = document.environment !== 'PRODUCTION' || (document.providerProtocol ?? '').startsWith('SANDBOX');
    const returning = document.purpose === 'SALE_RETURN' || document.purpose === 'PURCHASE_RETURN';
    return {
      issuer: {
        name: organization.name,
        document: branch?.document ?? organization.document,
        stateRegistration: branch?.stateRegistration ?? organization.stateRegistration,
        street: branch?.street ?? organization.street,
        number: branch?.number ?? organization.number,
        district: branch?.district ?? organization.district,
        city: branch?.city ?? organization.city,
        state: branch?.state ?? organization.state,
        zipCode: branch?.zipCode ?? organization.zipCode,
        phone: branch?.phone ?? organization.phone,
      },
      recipient: recipient
        ? {
            name: recipient.name,
            document: recipient.document,
            stateRegistration: recipient.stateRegistration,
            street: recipient.street,
            number: recipient.number,
            district: recipient.district,
            city: recipient.city,
            state: recipient.state,
            zipCode: recipient.zipCode,
            phone: recipient.phone,
          }
        : null,
      number: document.number,
      series: document.series,
      emittedAt: document.authorizedAt ?? document.createdAt,
      operation:
        document.purpose === 'SALE' ? 'SAIDA' : 'ENTRADA',
      nature:
        payload.nature ??
        (document.purpose === 'SALE_RETURN'
          ? 'Devolução de venda de mercadoria'
          : document.purpose === 'PURCHASE_RETURN'
            ? 'Devolução de compra para comercialização'
            : document.purpose === 'PURCHASE_ENTRY'
              ? 'Compra para comercialização'
              : 'Venda de mercadoria'),
      accessKey: document.accessKey,
      protocol: document.providerProtocol,
      environment: document.environment === 'PRODUCTION' ? 'PRODUCTION' : 'HOMOLOGATION',
      authorized: document.status === 'AUTHORIZED',
      testDocument,
      orderNumber: payload.orderNumber ?? order?.number ?? '',
      carrierName: returning || !order ? null : order.carrierName,
      freightAmount: returning || !order ? '0' : order.freightAmount,
      productTotal,
      icmsBase: document.taxBaseTotal,
      icmsAmount: document.icmsTotal,
      invoices:
        returning || !order
          ? []
          : titles
              .sort((left, right) => left.installment - right.installment)
              .map((title) => ({
                number: `${order.number}/${title.installment}`,
                dueDate: title.dueDate.split('-').reverse().join('/'),
                amount: title.amount,
              })),
      items: lines.map((line) => ({
        code: line.code,
        name: line.name,
        ncm: line.ncm,
        cst: line.csosn ?? line.cst,
        cfop: line.cfop,
        unit: line.unit,
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        lineTotal: line.lineTotal ?? '0',
        icmsBase: line.icmsBase,
        icmsAmount: line.icmsAmount,
        icmsRate: line.icmsRate,
      })),
      extra: document.referencedAccessKey
        ? `Referência à NF-e ${document.referencedAccessKey}`
        : (payload.note ?? null),
    };
  }

  private async finishSefaz(
    tx: AppTransaction,
    principal: AuthenticatedUser,
    documentId: string,
    answer: SefazAnswer,
    linkDown = false,
  ) {
    const document = await tx.query.fiscalDocuments.findFirst({
      where: and(
        eq(fiscalDocuments.organizationId, principal.organizationId),
        eq(fiscalDocuments.id, documentId),
      ),
    });
    if (!document) throw new DomainError('Fiscal document not found', HttpStatus.NOT_FOUND);
    if (answer.authorized && answer.protocol) {
      assertFiscalTransition('QUEUED', 'SUBMITTED');
      assertFiscalTransition('SUBMITTED', 'AUTHORIZED');
      const [authorized] = await tx
        .update(fiscalDocuments)
        .set({
          status: 'AUTHORIZED',
          providerProtocol: answer.protocol,
          authorizedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(fiscalDocuments.id, document.id))
        .returning();
      await refreshOrderFiscalStatus(tx, principal.organizationId, document.salesOrderId);
      await tx.insert(auditEvents).values(
        this.audit.event({
          organizationId: principal.organizationId,
          actorUserId: principal.userId,
          action: 'fiscal_document.authorized',
          entityType: 'fiscal_document',
          entityId: document.id,
          payload: { protocol: answer.protocol, code: answer.code },
        }),
      );
      const { signedXml, ...visible } = authorized!;
      void signedXml;
      return { ...visible, idempotent: false };
    }
    if (linkDown && document.kind === 'NFCE' && document.signedXml) {
      const current =
        document.payload && typeof document.payload === 'object'
          ? (document.payload as Record<string, unknown>)
          : {};
      const deadline = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
      const [queued] = await tx
        .update(fiscalDocuments)
        .set({
          status: 'QUEUED',
          rejectionReason: null,
          payload: {
            ...current,
            contingency: true,
            contingencyDeadline: deadline,
            note: 'SEFAZ sem resposta. NFC-e assinada em contingência offline. Transmitir em até 24 horas.',
          },
          updatedAt: new Date(),
        })
        .where(eq(fiscalDocuments.id, document.id))
        .returning();
      if (document.salesOrderId) {
        await tx
          .update(salesOrders)
          .set({ fiscalStatus: 'PENDING', updatedAt: new Date() })
          .where(eq(salesOrders.id, document.salesOrderId));
      }
      await tx.insert(auditEvents).values(
        this.audit.event({
          organizationId: principal.organizationId,
          actorUserId: principal.userId,
          action: 'fiscal_document.contingency',
          entityType: 'fiscal_document',
          entityId: document.id,
          payload: { deadline, reason: answer.reason },
        }),
      );
      const { signedXml, ...visible } = queued!;
      void signedXml;
      return { ...visible, idempotent: false };
    }
    assertFiscalTransition('QUEUED', 'REJECTED');
    const [rejected] = await tx
      .update(fiscalDocuments)
      .set({
        status: 'REJECTED',
        rejectionReason: answer.reason.slice(0, 500),
        updatedAt: new Date(),
      })
      .where(eq(fiscalDocuments.id, document.id))
      .returning();
    await refreshOrderFiscalStatus(tx, principal.organizationId, document.salesOrderId);
    const { signedXml, ...visible } = rejected!;
    void signedXml;
    return { ...visible, idempotent: false };
  }
}

export function sandboxAccessKey(input: {
  state: string | null;
  document: string | null;
  series: string;
  number: number;
  model: '55' | '65';
}): string | null {
  const state = input.state?.trim().toUpperCase() ?? '';
  const cnpj = (input.document ?? '').replace(/\D/g, '');
  if (!/^[A-Z]{2}$/.test(state) || cnpj.length !== 14) return null;
  try {
    return buildAccessKey({
      state,
      yearMonth: emissionStamp(state).yearMonth,
      cnpj,
      model: input.model,
      series: input.series,
      number: input.number,
      numericCode: numericCode(),
    });
  } catch {
    return null;
  }
}

export async function nextFiscalNumber(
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
        eq(fiscalDocuments.purpose, 'SALE'),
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
  orderId: string | null,
) {
  if (!orderId) return;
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

@Controller('fiscal/certificates')
export class FiscalCertificateController {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  list(@CurrentTenant() principal: AuthenticatedUser) {
    assertPermission(principal, 'organization.write');
    return this.database.db
      .select({
        id: fiscalCertificates.id,
        branchId: fiscalCertificates.branchId,
        kind: fiscalCertificates.kind,
        keyMode: fiscalCertificates.keyMode,
        subject: fiscalCertificates.subject,
        notAfter: fiscalCertificates.notAfter,
        createdAt: fiscalCertificates.createdAt,
      })
      .from(fiscalCertificates)
      .where(eq(fiscalCertificates.organizationId, principal.organizationId));
  }

  @Post()
  async upload(
    @CurrentTenant() principal: AuthenticatedUser,
    @Body(new ZodValidationPipe(uploadFiscalCertificateRequestSchema))
    input: UploadFiscalCertificateRequest,
  ) {
    assertPermission(principal, 'organization.write');
    const branch = await this.database.db.query.branches.findFirst({
      where: and(
        eq(branches.organizationId, principal.organizationId),
        eq(branches.id, input.branchId),
      ),
    });
    if (!branch) throw new DomainError('Branch not found', HttpStatus.NOT_FOUND);
    let opened: ReturnType<typeof inspectCertificate>;
    try {
      opened = inspectCertificate(input.pfxBase64, input.password);
    } catch (error) {
      throw domainProblem(
        'FISCAL_CERTIFICATE',
        error instanceof Error ? error.message : 'Certificado inválido',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
    if (opened.notAfter.getTime() < Date.now()) {
      throw domainProblem('FISCAL_CERTIFICATE', `Certificado ${opened.kind} vencido`, HttpStatus.UNPROCESSABLE_ENTITY);
    }
    const storedPassword = opened.keyMode === 'FILE' ? input.password : '';
    const [saved] = await this.database.db
      .insert(fiscalCertificates)
      .values({
        organizationId: principal.organizationId,
        branchId: branch.id,
        pfxSealed: sealSecret(input.pfxBase64),
        passwordSealed: sealSecret(storedPassword),
        kind: opened.kind,
        keyMode: opened.keyMode,
        subject: opened.subject,
        notAfter: opened.notAfter,
      })
      .onConflictDoUpdate({
        target: [fiscalCertificates.organizationId, fiscalCertificates.branchId],
        set: {
          pfxSealed: sealSecret(input.pfxBase64),
          passwordSealed: sealSecret(storedPassword),
          kind: opened.kind,
          keyMode: opened.keyMode,
          subject: opened.subject,
          notAfter: opened.notAfter,
        },
      })
      .returning({
        id: fiscalCertificates.id,
        branchId: fiscalCertificates.branchId,
        kind: fiscalCertificates.kind,
        keyMode: fiscalCertificates.keyMode,
        subject: fiscalCertificates.subject,
        notAfter: fiscalCertificates.notAfter,
      });
    await this.database.db.insert(auditEvents).values(
      this.audit.event({
        organizationId: principal.organizationId,
        actorUserId: principal.userId,
        action: 'fiscal_certificate.saved',
        entityType: 'fiscal_certificate',
        entityId: saved!.id,
        payload: { branchId: branch.id, subject: opened.subject, kind: opened.kind, keyMode: opened.keyMode },
      }),
    );
    return saved;
  }

  @Delete(':branchId')
  async remove(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('branchId', new ZodValidationPipe(uuidSchema)) branchId: string,
  ) {
    assertPermission(principal, 'organization.write');
    const [removed] = await this.database.db
      .delete(fiscalCertificates)
      .where(
        and(
          eq(fiscalCertificates.organizationId, principal.organizationId),
          eq(fiscalCertificates.branchId, branchId),
        ),
      )
      .returning({ id: fiscalCertificates.id });
    if (!removed) throw new DomainError('Certificate not found', HttpStatus.NOT_FOUND);
    return { removed: true };
  }
}

@Module({
  imports: [AuditModule],
  controllers: [FiscalController, FiscalCertificateController],
})
export class FiscalModule {}
