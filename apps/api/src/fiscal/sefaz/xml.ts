import Decimal from 'decimal.js';

import { renderIbsCbsDocument, renderIbsCbsItem, type IbsCbsXmlLine } from '../ibs-cbs';
import { qrCodeUrl } from './endpoints';
import { nfceQrCode } from './qrcode';

const HOMOLOGATION_NAME = 'NF-E EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL';

export type FiscalParty = {
  document: string;
  name: string;
  stateRegistration: string | null;
  street: string;
  number: string;
  district: string;
  city: string;
  cityCode: string;
  state: string;
  zipCode: string;
  phone: string | null;
};

export type FiscalLine = {
  code: string;
  name: string;
  ncm: string;
  cfop: string;
  unit: string;
  quantity: string;
  unitPrice: string;
  lineTotal: string;
  originCode: string | null;
  icmsCst: string | null;
  icmsCsosn: string | null;
  icmsRate: string | null;
  pisCst: string | null;
  pisRate: string | null;
  cofinsCst: string | null;
  cofinsRate: string | null;
  ibsCbs?: IbsCbsXmlLine | null;
};

export type FiscalNoteInput = {
  kind: 'NFCE' | 'NFE';
  environment: 'PRODUCTION' | 'HOMOLOGATION';
  accessKey: string;
  series: string;
  number: number;
  emittedAt: string;
  crt: string;
  nature: string;
  issuer: FiscalParty;
  customer: (FiscalParty & { taxPayerType: string | null }) | null;
  interstate: boolean;
  lines: FiscalLine[];
  total: string;
  cscId: string | null;
  cscToken: string | null;
  purpose?: 'SALE' | 'SALE_RETURN' | 'PURCHASE_RETURN';
  referencedAccessKey?: string | null;
  payments?: FiscalPayment[];
  change?: string;
};

export type FiscalPayment = { method: string; amount: string };

const TENDER: Record<string, { code: string; card: boolean }> = {
  CASH: { code: '01', card: false },
  PIX: { code: '17', card: false },
  CARD: { code: '03', card: true },
  DEBIT: { code: '04', card: true },
  STORE_CREDIT: { code: '05', card: false },
};

function esc(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function money(value: Decimal.Value): string {
  return new Decimal(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
}

function qty(value: string): string {
  return new Decimal(value).toDecimalPlaces(4, Decimal.ROUND_HALF_UP).toFixed(4);
}

function unitAmount(quantity: string, unitPrice: string, lineTotal: string): string {
  const rounded = new Decimal(quantity).mul(unitPrice).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  if (rounded.eq(new Decimal(lineTotal))) {
    return new Decimal(unitPrice).toDecimalPlaces(10, Decimal.ROUND_HALF_UP).toFixed(10);
  }
  return new Decimal(lineTotal).div(quantity).toDecimalPlaces(10, Decimal.ROUND_HALF_UP).toFixed(10);
}

function digits(value: string): string {
  return value.replace(/\D/g, '');
}

function address(party: FiscalParty, tag: string): string {
  return `<${tag}><xLgr>${esc(party.street)}</xLgr><nro>${esc(party.number)}</nro><xBairro>${esc(party.district)}</xBairro><cMun>${party.cityCode}</cMun><xMun>${esc(party.city)}</xMun><UF>${party.state}</UF><CEP>${digits(party.zipCode)}</CEP><cPais>1058</cPais><xPais>BRASIL</xPais>${party.phone ? `<fone>${digits(party.phone)}</fone>` : ''}</${tag}>`;
}

function icms(line: FiscalLine, crt: string): { xml: string; base: Decimal; amount: Decimal } {
  const origin = line.originCode && /^[0-8]$/.test(line.originCode) ? line.originCode : '0';
  const simples = crt === '1' || crt === '4';
  if (simples) {
    const csosn = line.icmsCsosn ?? '';
    if (!['102', '103', '300', '400'].includes(csosn)) {
      throw new Error(`CSOSN ${csosn || 'vazio'} ainda não sai na nota`);
    }
    return {
      xml: `<ICMS><ICMSSN102><orig>${origin}</orig><CSOSN>${csosn}</CSOSN></ICMSSN102></ICMS>`,
      base: new Decimal(0),
      amount: new Decimal(0),
    };
  }
  const cst = line.icmsCst ?? '';
  if (cst === '00' || cst === '20') {
    const rate = line.icmsRate ?? '';
    if (!rate) throw new Error('Alíquota de ICMS obrigatória para este CST');
    const group = cst === '00' ? 'ICMS00' : 'ICMS20';
    const amount = new Decimal(line.lineTotal).mul(rate).div(100);
    return {
      xml: `<ICMS><${group}><orig>${origin}</orig><CST>${cst}</CST><modBC>3</modBC><vBC>${money(line.lineTotal)}</vBC><pICMS>${money(rate)}</pICMS><vICMS>${money(amount)}</vICMS></${group}></ICMS>`,
      base: new Decimal(line.lineTotal),
      amount,
    };
  }
  if (['40', '41', '50'].includes(cst)) {
    return {
      xml: `<ICMS><ICMS40><orig>${origin}</orig><CST>${cst}</CST></ICMS40></ICMS>`,
      base: new Decimal(0),
      amount: new Decimal(0),
    };
  }
  throw new Error(`CST de ICMS ${cst || 'vazio'} ainda não sai na nota`);
}

function contribution(
  name: 'PIS' | 'COFINS',
  cst: string | null,
  rate: string | null,
  lineTotal: string,
): { xml: string; amount: Decimal } {
  const code = cst ?? '';
  if (['04', '05', '06', '07', '08', '09'].includes(code)) {
    return {
      xml: `<${name}><${name}NT><CST>${code}</CST></${name}NT></${name}>`,
      amount: new Decimal(0),
    };
  }
  if (['01', '02'].includes(code)) {
    if (!rate) throw new Error(`Alíquota de ${name} obrigatória para este CST`);
    const amount = new Decimal(lineTotal).mul(rate).div(100);
    return {
      xml: `<${name}><${name}Aliq><CST>${code}</CST><vBC>${money(lineTotal)}</vBC><p${name}>${money(rate)}</p${name}><v${name}>${money(amount)}</v${name}></${name}Aliq></${name}>`,
      amount,
    };
  }
  if (['49', '99'].includes(code)) {
    const percent = rate ?? '0';
    const amount = new Decimal(lineTotal).mul(percent).div(100);
    return {
      xml: `<${name}><${name}Outr><CST>${code}</CST><vBC>${money(lineTotal)}</vBC><p${name}>${money(percent)}</p${name}><v${name}>${money(amount)}</v${name}></${name}Outr></${name}>`,
      amount,
    };
  }
  throw new Error(`CST de ${name} ${code || 'vazio'} ainda não sai na nota`);
}

export function lineTaxAmounts(line: FiscalLine, crt: string): { icms: string; pis: string; cofins: string } {
  const tax = icms(line, crt);
  const pis = contribution('PIS', line.pisCst, line.pisRate, line.lineTotal);
  const cofins = contribution('COFINS', line.cofinsCst, line.cofinsRate, line.lineTotal);
  return { icms: money(tax.amount), pis: money(pis.amount), cofins: money(cofins.amount) };
}

export function renderInfNFe(input: FiscalNoteInput): { inf: string; icmsBase: string; icms: string; pis: string; cofins: string } {
  const model = input.kind === 'NFCE' ? '65' : '55';
  const tpAmb = input.environment === 'PRODUCTION' ? '1' : '2';
  const homologation = input.environment === 'HOMOLOGATION';
  let icmsBase = new Decimal(0);
  let icmsAmount = new Decimal(0);
  let pisAmount = new Decimal(0);
  let cofinsAmount = new Decimal(0);
  const ibsLines: IbsCbsXmlLine[] = [];
  const items = input.lines
    .map((line, index) => {
      const tax = icms(line, input.crt);
      const pis = contribution('PIS', line.pisCst, line.pisRate, line.lineTotal);
      const cofins = contribution('COFINS', line.cofinsCst, line.cofinsRate, line.lineTotal);
      icmsBase = icmsBase.plus(tax.base);
      icmsAmount = icmsAmount.plus(tax.amount);
      pisAmount = pisAmount.plus(pis.amount);
      cofinsAmount = cofinsAmount.plus(cofins.amount);
      if (line.ibsCbs) ibsLines.push(line.ibsCbs);
      const ibsXml = line.ibsCbs ? renderIbsCbsItem(line.ibsCbs) : '';
      const name = homologation && index === 0 ? HOMOLOGATION_NAME : line.name;
      return `<det nItem="${index + 1}"><prod><cProd>${esc(line.code)}</cProd><cEAN>SEM GTIN</cEAN><xProd>${esc(name)}</xProd><NCM>${line.ncm}</NCM><CFOP>${line.cfop}</CFOP><uCom>${esc(line.unit)}</uCom><qCom>${qty(line.quantity)}</qCom><vUnCom>${unitAmount(line.quantity, line.unitPrice, line.lineTotal)}</vUnCom><vProd>${money(line.lineTotal)}</vProd><cEANTrib>SEM GTIN</cEANTrib><uTrib>${esc(line.unit)}</uTrib><qTrib>${qty(line.quantity)}</qTrib><vUnTrib>${unitAmount(line.quantity, line.unitPrice, line.lineTotal)}</vUnTrib><indTot>1</indTot></prod><imposto>${tax.xml}${pis.xml}${cofins.xml}${ibsXml}</imposto></det>`;
    })
    .join('');
  const devolution = input.purpose === 'SALE_RETURN' || input.purpose === 'PURCHASE_RETURN';
  const referencedAccessKey = input.referencedAccessKey ?? '';
  if (devolution && !/^\d{44}$/.test(referencedAccessKey)) {
    throw new Error('A nota de devolução precisa da chave de 44 dígitos da nota original.');
  }
  const tpNf = input.purpose === 'SALE_RETURN' ? '0' : '1';
  const finNFe = devolution ? '4' : '1';
  const reference = devolution ? `<NFref><refNFe>${referencedAccessKey}</refNFe></NFref>` : '';
  const complement = devolution
    ? `Devolucao referente a NF-e ${referencedAccessKey}.`
    : 'Emitida pelo Kommex.';
  const emissionYear = Number(input.emittedAt.slice(0, 4));
  const ibsDocument = renderIbsCbsDocument({
    lines: ibsLines,
    year: Number.isFinite(emissionYear) ? emissionYear : 2026,
    merchandiseTotal: input.total,
  });
  const paymentXml = devolution
    ? '<pag><detPag><tPag>90</tPag><vPag>0.00</vPag></detPag></pag>'
    : paymentGroup({
        kind: input.kind,
        total: ibsDocument.invoiceTotal,
        payments: input.payments,
        change: input.change,
      });
  const customer =
    input.customer == null
      ? ''
      : `<dest>${digits(input.customer.document).length === 14 ? `<CNPJ>${digits(input.customer.document)}</CNPJ>` : `<CPF>${digits(input.customer.document)}</CPF>`}<xNome>${esc(homologation ? HOMOLOGATION_NAME : input.customer.name)}</xNome>${address(input.customer, 'enderDest')}<indIEDest>${input.customer.taxPayerType === 'CONTRIBUTOR' ? '1' : input.customer.taxPayerType === 'EXEMPT' ? '2' : '9'}</indIEDest>${input.customer.taxPayerType === 'CONTRIBUTOR' && input.customer.stateRegistration ? `<IE>${esc(input.customer.stateRegistration)}</IE>` : ''}</dest>`;
  const inf = `<infNFe xmlns="http://www.portalfiscal.inf.br/nfe" Id="NFe${input.accessKey}" versao="4.00"><ide><cUF>${input.issuer.cityCode.slice(0, 2)}</cUF><cNF>${input.accessKey.slice(35, 43)}</cNF><natOp>${esc(input.nature)}</natOp><mod>${model}</mod><serie>${Number(input.series)}</serie><nNF>${input.number}</nNF><dhEmi>${input.emittedAt}</dhEmi><tpNF>${tpNf}</tpNF><idDest>${input.interstate ? '2' : '1'}</idDest><cMunFG>${input.issuer.cityCode}</cMunFG><tpImp>${model === '65' ? '4' : '1'}</tpImp><tpEmis>1</tpEmis><cDV>${input.accessKey.slice(43)}</cDV><tpAmb>${tpAmb}</tpAmb><finNFe>${finNFe}</finNFe><indFinal>${model === '65' || input.customer?.taxPayerType !== 'CONTRIBUTOR' ? '1' : '0'}</indFinal><indPres>${model === '65' ? '1' : '2'}</indPres><procEmi>0</procEmi><verProc>Kommex</verProc>${reference}</ide><emit><CNPJ>${digits(input.issuer.document)}</CNPJ><xNome>${esc(input.issuer.name)}</xNome>${address(input.issuer, 'enderEmit')}<IE>${esc(input.issuer.stateRegistration ?? '')}</IE><CRT>${input.crt}</CRT></emit>${customer}${items}<total><ICMSTot><vBC>${money(icmsBase)}</vBC><vICMS>${money(icmsAmount)}</vICMS><vICMSDeson>0.00</vICMSDeson><vFCP>0.00</vFCP><vBCST>0.00</vBCST><vST>0.00</vST><vFCPST>0.00</vFCPST><vFCPSTRet>0.00</vFCPSTRet><vProd>${money(input.total)}</vProd><vFrete>0.00</vFrete><vSeg>0.00</vSeg><vDesc>0.00</vDesc><vII>0.00</vII><vIPI>0.00</vIPI><vIPIDevol>0.00</vIPIDevol><vPIS>${money(pisAmount)}</vPIS><vCOFINS>${money(cofinsAmount)}</vCOFINS><vOutro>0.00</vOutro><vNF>${ibsDocument.invoiceTotal}</vNF></ICMSTot>${ibsDocument.xml}</total><transp><modFrete>9</modFrete></transp>${paymentXml}<infAdic><infCpl>${esc(complement)}</infCpl></infAdic></infNFe>`;
  return { inf, icmsBase: money(icmsBase), icms: money(icmsAmount), pis: money(pisAmount), cofins: money(cofinsAmount) };
}

function paymentGroup(input: {
  kind: 'NFCE' | 'NFE';
  total: string;
  payments?: FiscalPayment[];
  change?: string;
}): string {
  if (!input.payments) {
    const description = input.kind === 'NFE' ? '<xPag>Pagamento informado no pedido</xPag>' : '';
    return `<pag><detPag><tPag>${input.kind === 'NFCE' ? '01' : '99'}</tPag>${description}<vPag>${money(input.total)}</vPag></detPag></pag>`;
  }

  const note = new Decimal(money(input.total));
  const recorded = input.payments
    .map((payment) => ({ method: payment.method, amount: new Decimal(payment.amount || 0) }))
    .filter((payment) => payment.amount.gt(0));
  const tendered = recorded.reduce((sum, payment) => sum.plus(payment.amount), new Decimal(0));
  const cash = recorded
    .filter((payment) => payment.method === 'CASH')
    .reduce((sum, payment) => sum.plus(payment.amount), new Decimal(0));
  const change = Decimal.min(Decimal.max(new Decimal(input.change || 0), 0), cash);
  const applied = Decimal.max(tendered.minus(change), 0);

  type Line = { code: string; amount: Decimal; description?: string; card: boolean };
  const asLine = (method: string, amount: Decimal): Line => {
    const known = TENDER[method];
    if (known) return { code: known.code, amount, card: known.card };
    return { code: '99', amount, description: method.slice(0, 60) || 'Outros', card: false };
  };

  let lines: Line[];
  let troco = new Decimal(0);
  if (!recorded.length) {
    lines = [{ code: '99', amount: note, description: 'A prazo', card: false }];
  } else if (applied.lte(note)) {
    lines = recorded.map((payment) => asLine(payment.method, payment.amount));
    const remainder = note.minus(applied);
    if (remainder.gt(0)) lines.push({ code: '99', amount: remainder, description: 'A prazo', card: false });
    troco = change;
  } else {
    const parts = share(note, recorded.map((payment) => payment.amount));
    lines = recorded.map((payment, index) => asLine(payment.method, parts[index] ?? new Decimal(0)));
  }

  lines = lines.filter((line) => line.amount.gt(0));
  if (!lines.length) lines = [{ code: '99', amount: note, description: 'Nao informado', card: false }];

  const rounded = lines.map((line) => ({ ...line, amount: new Decimal(money(line.amount)) }));
  const target = note.plus(new Decimal(money(troco)));
  const drift = target.minus(rounded.reduce((sum, line) => sum.plus(line.amount), new Decimal(0)));
  const last = rounded[rounded.length - 1]!;
  last.amount = last.amount.plus(drift);

  const det = rounded
    .map((line) => {
      const description = line.code === '99' ? `<xPag>${esc((line.description || 'Outros').slice(0, 60))}</xPag>` : '';
      const card = line.card ? '<card><tpIntegra>2</tpIntegra></card>' : '';
      return `<detPag><tPag>${line.code}</tPag>${description}<vPag>${money(line.amount)}</vPag>${card}</detPag>`;
    })
    .join('');
  const trocoXml = troco.gt(0) ? `<vTroco>${money(troco)}</vTroco>` : '';
  return `<pag>${det}${trocoXml}</pag>`;
}

function share(total: Decimal, parts: Decimal[]): Decimal[] {
  const base = parts.reduce((sum, part) => sum.plus(part), new Decimal(0));
  if (base.lte(0)) return parts.map(() => new Decimal(0));
  const raw = parts.map((part) => total.mul(part).div(base).toDecimalPlaces(2, Decimal.ROUND_HALF_UP));
  const drift = total.minus(raw.reduce((sum, part) => sum.plus(part), new Decimal(0)));
  const last = raw.length - 1;
  raw[last] = raw[last]!.plus(drift);
  return raw;
}

export function assembleNFe(input: FiscalNoteInput, signature: string): string {
  const { inf } = renderInfNFe(input);
  const qr =
    input.kind === 'NFCE'
      ? `<infNFeSupl><qrCode>${esc(nfceQrCode({ state: input.issuer.state, environment: input.environment, accessKey: input.accessKey, cscId: input.cscId ?? '', cscToken: input.cscToken ?? '' }))}</qrCode><urlChave>${esc(qrCodeUrl(input.issuer.state, input.environment))}</urlChave></infNFeSupl>`
      : '';
  return `<?xml version="1.0" encoding="UTF-8"?><NFe xmlns="http://www.portalfiscal.inf.br/nfe">${inf}${signature}${qr}</NFe>`;
}
