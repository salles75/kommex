import { HttpStatus } from '@nestjs/common';
import { fiscalScenario, type FiscalChannel } from '@kommex/contracts';
import Decimal from 'decimal.js';

import { domainProblem } from '../common/http';

export const FISCAL_DATA_MISSING = 'FISCAL_DATA_MISSING';
export const FISCAL_PROVIDER_NOT_CONFIGURED = 'FISCAL_PROVIDER_NOT_CONFIGURED';
export const FISCAL_CANCEL_WINDOW = 'FISCAL_CANCEL_WINDOW';
export const FISCAL_KIND_MISMATCH = 'FISCAL_KIND_MISMATCH';
export const FISCAL_CCE_FORBIDDEN = 'FISCAL_CCE_FORBIDDEN';
export const FISCAL_NFCE_LIMIT = 'FISCAL_NFCE_LIMIT';

export type FiscalStatus =
  | 'DRAFT'
  | 'VALIDATED'
  | 'QUEUED'
  | 'SUBMITTED'
  | 'AUTHORIZED'
  | 'REJECTED'
  | 'CANCELED';

const NEXT: Record<FiscalStatus, readonly FiscalStatus[]> = {
  DRAFT: ['VALIDATED'],
  VALIDATED: ['QUEUED'],
  QUEUED: ['SUBMITTED', 'REJECTED'],
  SUBMITTED: ['AUTHORIZED', 'REJECTED'],
  AUTHORIZED: ['CANCELED'],
  REJECTED: ['QUEUED'],
  CANCELED: [],
};

export function assertFiscalTransition(from: FiscalStatus, to: FiscalStatus): void {
  if (!NEXT[from].includes(to)) {
    throw domainProblem(
      'FISCAL_TRANSITION',
      `Fiscal document cannot move from ${from} to ${to}`,
      HttpStatus.CONFLICT,
    );
  }
}

export function missingFiscalFields(input: {
  kind: 'NFCE' | 'NFE';
  organizationDocument: string | null;
  branchState: string | null;
  branchCity: string | null;
  customerDocument?: string | null;
  lines: Array<{ ncm: string | null; cfop: string | null; name: string }>;
}): string[] {
  const missing: string[] = [];
  if (!input.organizationDocument) missing.push('organization.document');
  if (!input.branchState) missing.push('branch.state');
  if (!input.branchCity) missing.push('branch.city');
  if (input.kind === 'NFE' && !input.customerDocument) missing.push('customer.document');
  input.lines.forEach((line, index) => {
    if (!line.ncm) missing.push(`items.${index}.ncm`);
    if (!line.cfop) missing.push(`items.${index}.cfop`);
  });
  return missing;
}

export function assertFiscalData(input: Parameters<typeof missingFiscalFields>[0]): void {
  const missing = missingFiscalFields(input);
  if (missing.length) {
    throw domainProblem(
      FISCAL_DATA_MISSING,
      `Fiscal data missing: ${missing.join(', ')}`,
      HttpStatus.UNPROCESSABLE_ENTITY,
    );
  }
}

export function withinCancelWindow(authorizedAt: Date, minutes: number, now: Date): boolean {
  return now.getTime() - authorizedAt.getTime() <= minutes * 60_000;
}

export function assertFiscalKind(input: {
  kind: 'NFCE' | 'NFE';
  channel: FiscalChannel;
  carrierName: string | null;
  customer: { taxPayerType: 'CONTRIBUTOR' | 'EXEMPT' | 'NON_CONTRIBUTOR' | null } | null;
  customerState?: string | null;
  issuerState?: string | null;
}): void {
  const scenario = fiscalScenario({
    channel: input.channel,
    carrierName: input.carrierName,
    customer: input.customer,
    customerState: input.customerState,
    issuerState: input.issuerState,
  });
  if (input.kind === scenario.kind) return;
  throw domainProblem(FISCAL_KIND_MISMATCH, scenario.reason, HttpStatus.CONFLICT);
}

export function assertNfceAmount(input: {
  kind: 'NFCE' | 'NFE';
  total: Decimal.Value;
  maxAmount: Decimal.Value;
  contingencyMaxAmount: Decimal.Value;
  contingency: boolean;
}): void {
  if (input.kind !== 'NFCE') return;
  const total = new Decimal(input.total);
  const limit = new Decimal(input.contingency ? input.contingencyMaxAmount : input.maxAmount);
  if (total.lessThanOrEqualTo(limit)) return;
  throw domainProblem(
    FISCAL_NFCE_LIMIT,
    input.contingency
      ? `O valor passa do limite de contingência da NFC-e (${limit.toFixed(2)}). Emita NF-e.`
      : `O valor passa do limite da NFC-e deste estado (${limit.toFixed(2)}). Emita NF-e.`,
    HttpStatus.CONFLICT,
  );
}

export function nfeOperationGaps(input: {
  channel: FiscalChannel;
  carrierName: string | null;
  interstate: boolean;
  customer: {
    taxPayerType: 'CONTRIBUTOR' | 'EXEMPT' | 'NON_CONTRIBUTOR' | null;
    stateRegistration: string | null;
  } | null;
  lines: Array<{ icmsRate: string | null; icmsDestinationRate: string | null }>;
}): string[] {
  const missing: string[] = [];
  if (input.customer?.taxPayerType === 'CONTRIBUTOR' && !input.customer.stateRegistration?.trim()) {
    missing.push('inscrição estadual do destinatário');
  }
  if (input.channel === 'ORDER' && !input.carrierName?.trim()) missing.push('transportadora');
  const consumer = input.customer?.taxPayerType !== 'CONTRIBUTOR';
  if (
    input.interstate &&
    consumer &&
    input.lines.some((line) => !line.icmsRate || !line.icmsDestinationRate)
  ) {
    missing.push('alíquotas de DIFAL (ICMS de origem e ICMS interno de destino)');
  }
  return missing;
}

export function assertCorrectionAllowed(kind: 'NFCE' | 'NFE', status: string): void {
  if (kind !== 'NFE') {
    throw domainProblem(
      FISCAL_CCE_FORBIDDEN,
      'NFC-e não aceita carta de correção eletrônica.',
      HttpStatus.CONFLICT,
    );
  }
  if (status !== 'AUTHORIZED') {
    throw domainProblem(
      'FISCAL_TRANSITION',
      'A carta de correção só entra em NF-e autorizada.',
      HttpStatus.CONFLICT,
    );
  }
}

export function orderFiscalStatus(
  authorizedQuantities: Map<string, number>,
  orderQuantities: Map<string, number>,
): 'NONE' | 'PARTIAL' | 'AUTHORIZED' {
  let any = false;
  let complete = orderQuantities.size > 0;
  for (const [productId, quantity] of orderQuantities) {
    const authorized = authorizedQuantities.get(productId) ?? 0;
    if (authorized > 0) any = true;
    if (authorized + 0.00001 < quantity) complete = false;
  }
  if (!any) return 'NONE';
  return complete ? 'AUTHORIZED' : 'PARTIAL';
}

export function sandboxProtocol(documentId: string): string {
  return `SANDBOX-${documentId}`;
}

export const SANDBOX_DOCUMENT = '99999999000191';
export const SANDBOX_STATE = 'SP';
export const SANDBOX_CITY = 'Homologacao';
export const SANDBOX_NCM = '00000000';
const SANDBOX_CFOP_INTERNAL = '5102';
const SANDBOX_CFOP_INTERSTATE = '6102';

export function applySandboxStandIn(input: {
  kind: 'NFCE' | 'NFE';
  organizationDocument: string | null;
  branchState: string | null;
  branchCity: string | null;
  customerDocument: string | null;
  interstate: boolean;
  lines: Array<{ ncm: string | null; cfop: string | null; name: string }>;
}): {
  organizationDocument: string | null;
  branchState: string | null;
  branchCity: string | null;
  customerDocument: string | null;
  lines: Array<{ ncm: string | null; cfop: string | null; name: string }>;
  filled: string[];
} {
  const filled: string[] = [];
  const fill = (path: string, current: string | null, fallback: string): string => {
    if (current) return current;
    filled.push(path);
    return fallback;
  };
  const organizationDocument = fill('organization.document', input.organizationDocument, SANDBOX_DOCUMENT);
  const branchState = fill('branch.state', input.branchState, SANDBOX_STATE);
  const branchCity = fill('branch.city', input.branchCity, SANDBOX_CITY);
  const customerDocument =
    input.kind === 'NFE'
      ? fill('customer.document', input.customerDocument, SANDBOX_DOCUMENT)
      : input.customerDocument;
  const lines = input.lines.map((line, index) => ({
    ...line,
    ncm: fill(`items.${index}.ncm`, line.ncm, SANDBOX_NCM),
    cfop: fill(
      `items.${index}.cfop`,
      line.cfop,
      input.interstate ? SANDBOX_CFOP_INTERSTATE : SANDBOX_CFOP_INTERNAL,
    ),
  }));
  return {
    organizationDocument,
    branchState,
    branchCity,
    customerDocument,
    lines,
    filled,
  };
}
