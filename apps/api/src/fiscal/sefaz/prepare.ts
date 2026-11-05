import { buildAccessKey, emissionStamp, numericCode, ufCode } from './access-key';
import { openCertificate, signInfNFe } from './sign';
import { cancelEventXml, correctionEventXml } from './transmit';
import { assembleNFe, renderInfNFe, type FiscalNoteInput } from './xml';

export function crtFromRegime(crt: string | null, taxRegime: string | null): string | null {
  if (crt === '1' || crt === '2' || crt === '3' || crt === '4') return crt;
  if (taxRegime === 'SIMPLES_NACIONAL') return '1';
  if (taxRegime === 'LUCRO_PRESUMIDO' || taxRegime === 'LUCRO_REAL') return '3';
  return null;
}

export function realFiscalGaps(input: {
  kind: 'NFCE' | 'NFE';
  crt: string | null;
  issuerDocument: string | null;
  issuerName: string | null;
  stateRegistration: string | null;
  street: string | null;
  number: string | null;
  district: string | null;
  city: string | null;
  cityCode: string | null;
  state: string | null;
  zipCode: string | null;
  cscId: string | null;
  cscToken: string | null;
  customer: {
    document: string | null;
    name: string | null;
    street: string | null;
    number: string | null;
    district: string | null;
    city: string | null;
    cityCode: string | null;
    state: string | null;
    zipCode: string | null;
  } | null;
  lines: Array<{ name: string; ncm: string | null; cfop: string | null; pisCst: string | null; cofinsCst: string | null }>;
}): string[] {
  const missing: string[] = [];
  if (!input.issuerDocument || input.issuerDocument.replace(/\D/g, '').length !== 14) missing.push('CNPJ');
  if (!input.issuerName) missing.push('razão social');
  if (!input.stateRegistration) missing.push('inscrição estadual');
  if (!input.crt) missing.push('CRT');
  if (!input.street || !input.number || !input.district) missing.push('endereço');
  if (!input.city || !input.state) missing.push('cidade e UF');
  if (!input.cityCode) missing.push('código IBGE do município');
  if (!input.zipCode) missing.push('CEP');
  if (input.cityCode && input.state && ufCode(input.state) && !input.cityCode.startsWith(ufCode(input.state)!)) {
    missing.push('código IBGE incompatível com a UF');
  }
  if (input.kind === 'NFCE' && (!input.cscId || !input.cscToken)) missing.push('CSC da NFC-e');
  if (input.kind === 'NFE') {
    if (!input.customer?.document) missing.push('CPF ou CNPJ do cliente');
    if (!input.customer?.name) missing.push('nome do cliente');
    if (!input.customer?.street || !input.customer.number || !input.customer.district) missing.push('endereço do cliente');
    if (!input.customer?.cityCode || !input.customer.state || !input.customer.zipCode) missing.push('município do cliente');
  }
  input.lines.forEach((line, index) => {
    if (!line.ncm) missing.push(`NCM do item ${index + 1}`);
    if (!line.cfop) missing.push(`CFOP do item ${index + 1}`);
    if (!line.pisCst) missing.push(`CST do PIS do item ${index + 1}`);
    if (!line.cofinsCst) missing.push(`CST da COFINS do item ${index + 1}`);
  });
  return missing;
}

export function signNote(input: FiscalNoteInput, pfxBase64: string, password: string): string {
  const opened = openCertificate(pfxBase64, password);
  const { inf } = renderInfNFe(input);
  const signature = signInfNFe(inf, opened.keyPem, opened.certificateBase64);
  return assembleNFe(input, signature);
}

export function buildRealNote(input: Omit<FiscalNoteInput, 'accessKey' | 'emittedAt'> & { emittedAt?: string }): {
  note: FiscalNoteInput;
  signedXml: string;
} {
  const stamp = emissionStamp(input.issuer.state);
  const accessKey = buildAccessKey({
    state: input.issuer.state,
    yearMonth: stamp.yearMonth,
    cnpj: input.issuer.document.replace(/\D/g, ''),
    model: input.kind === 'NFCE' ? '65' : '55',
    series: input.series,
    number: input.number,
    numericCode: numericCode(),
  });
  const note: FiscalNoteInput = { ...input, accessKey, emittedAt: stamp.emittedAt };
  return { note, signedXml: '' };
}

export function signedCancel(input: {
  accessKey: string;
  protocol: string;
  cnpj: string;
  state: string;
  environment: 'PRODUCTION' | 'HOMOLOGATION';
  pfxBase64: string;
  password: string;
}): string {
  const stateCode = ufCode(input.state);
  if (!stateCode) throw new Error(`UF sem código: ${input.state}`);
  const opened = openCertificate(input.pfxBase64, input.password);
  const raw = cancelEventXml({
    accessKey: input.accessKey,
    protocol: input.protocol,
    cnpj: input.cnpj.replace(/\D/g, ''),
    stateCode,
    environment: input.environment,
    emittedAt: emissionStamp(input.state).emittedAt,
  });
  const inf = raw.match(/<infEvento[\s\S]*<\/infEvento>/)?.[0];
  if (!inf) throw new Error('Evento de cancelamento incompleto');
  const signature = signInfNFe(inf, opened.keyPem, opened.certificateBase64);
  return raw.replace('</infEvento>', `</infEvento>${signature}`);
}

export function signedCorrection(input: {
  accessKey: string;
  cnpj: string;
  state: string;
  environment: 'PRODUCTION' | 'HOMOLOGATION';
  sequence: string;
  text: string;
  pfxBase64: string;
  password: string;
}): string {
  const stateCode = ufCode(input.state);
  if (!stateCode) throw new Error(`UF sem código: ${input.state}`);
  const opened = openCertificate(input.pfxBase64, input.password);
  const raw = correctionEventXml({
    accessKey: input.accessKey,
    cnpj: input.cnpj.replace(/\D/g, ''),
    stateCode,
    environment: input.environment,
    sequence: input.sequence,
    text: input.text,
    emittedAt: emissionStamp(input.state).emittedAt,
  });
  const inf = raw.match(/<infEvento[\s\S]*<\/infEvento>/)?.[0];
  if (!inf) throw new Error('Evento de carta de correção incompleto');
  const signature = signInfNFe(inf, opened.keyPem, opened.certificateBase64);
  return raw.replace('</infEvento>', `</infEvento>${signature}`);
}
