import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import {
  CorrectFiscalDocumentRequest,
  IssueFiscalDocumentRequest,
  IssueReturnFiscalDocumentRequest,
  UploadFiscalCertificateRequest,
  correctFiscalDocumentRequestSchema,
  issueFiscalDocumentRequestSchema,
  issueReturnFiscalDocumentRequestSchema,
  uploadFiscalCertificateRequestSchema,
  uuidSchema,
} from '@kommex/contracts';
import { and, eq, getTableColumns, sql } from 'drizzle-orm';
import { z } from 'zod';

import { AuditService } from '../audit/audit.module';
import { DomainError, ZodValidationPipe, domainProblem } from '../common/http';
import { DatabaseService } from '../database/database.service';
import { auditEvents, branches, fiscalCertificates, fiscalDocuments } from '../database/schema';
import { assertPermission, type AuthenticatedUser } from '../identity/identity.module';
import { sealSecret } from '../marketplace/marketplace-secret';
import { CurrentTenant } from '../tenants/tenants.module';
import { renderDanfe } from './danfe';
import { FiscalService, refreshOrderFiscalStatus, visibleDocument } from './fiscal.service';
import { renderNfceDanfe } from './nfce-danfe';
import { inspectCertificate } from './sefaz/certificate-kind';
import { authorizeNote, cancelNote, type SefazAnswer } from './sefaz/transmit';

const fiscalPreviewQuerySchema = z.object({
  salesOrderId: uuidSchema,
  kind: z.literal('NFE').default('NFE'),
  check: z.enum(['0', '1']).optional(),
});

@Controller('fiscal/documents')
export class FiscalController {
  constructor(
    private readonly database: DatabaseService,
    private readonly fiscal: FiscalService,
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
    const draft = await this.fiscal.draftMirror(principal.organizationId, query.salesOrderId);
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
      const receipt = await this.fiscal.nfceModel(principal.organizationId, id);
      const pdf = await renderNfceDanfe(receipt);
      const number = String(receipt.number ?? 0).padStart(6, '0');
      return { fileName: `danfe-nfce-${number}.pdf`, contentBase64: pdf.toString('base64') };
    }
    const model = await this.fiscal.danfeModel(principal.organizationId, id);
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
    const prepared = await this.database.db.transaction((tx) => this.fiscal.issueIn(tx, principal, input));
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
      this.fiscal.finishSefaz(tx, principal, prepared.document.id, answer, linkDown),
    );
  }

  @Post('returns')
  async issueReturn(
    @CurrentTenant() principal: AuthenticatedUser,
    @Body(new ZodValidationPipe(issueReturnFiscalDocumentRequestSchema))
    input: IssueReturnFiscalDocumentRequest,
  ) {
    assertPermission(principal, 'fiscal.issue');
    const prepared = await this.database.db.transaction((tx) => this.fiscal.issueReturnIn(tx, principal, input));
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
      this.fiscal.finishSefaz(tx, principal, prepared.document.id, answer),
    );
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  async cancel(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
  ) {
    assertPermission(principal, 'fiscal.cancel');
    const prepared = await this.database.db.transaction((tx) => this.fiscal.cancelIn(tx, principal, id));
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
    return this.database.db.transaction((tx) => this.fiscal.correctIn(tx, principal, id, input));
  }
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
