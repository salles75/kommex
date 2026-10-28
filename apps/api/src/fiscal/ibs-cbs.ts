import Decimal from 'decimal.js';

// NT 2025.002-RTC, grupo IBSCBS, e LC 214/2025, arts. 12, 343 e 346.
// 2025 e 2026: IBS da UF 0,1%, IBS do município 0% e CBS 0,9%.
// 2027 e 2028: IBS da UF e do município 0,05%; a CBS desse período ainda não foi publicada.
// A base é o valor da operação menos ICMS, PIS e COFINS conhecidos. IBS e CBS ficam por fora.
// Em 2026 esses valores não entram no total da nota. O Kommex não embute a tabela nacional
// de cClassTrib nem o Imposto Seletivo. O grupo só sai na nota com o envio ligado na empresa.

export type IbsCbsRates = {
  ibsUf: string;
  ibsMun: string;
  cbs: string | null;
};

export type IbsCbsCalculation = {
  status: 'empty' | 'ready' | 'blocked';
  reason: string | null;
  cst: string | null;
  cClassTrib: string | null;
  base: string | null;
  ibsUfRate: string | null;
  ibsUfAmount: string | null;
  ibsMunRate: string | null;
  ibsMunAmount: string | null;
  ibsAmount: string | null;
  cbsRate: string | null;
  cbsAmount: string | null;
};

export type IbsCbsXmlLine = {
  cst: string;
  cClassTrib: string;
  base: string;
  ibsUfRate: string;
  ibsUfAmount: string;
  ibsMunRate: string;
  ibsMunAmount: string;
  ibsAmount: string;
  cbsRate: string;
  cbsAmount: string;
};

const EMPTY_AMOUNTS = {
  base: null,
  ibsUfRate: null,
  ibsUfAmount: null,
  ibsMunRate: null,
  ibsMunAmount: null,
  ibsAmount: null,
  cbsRate: null,
  cbsAmount: null,
};

function money(value: Decimal.Value): string {
  return new Decimal(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
}

function clean(value: string | null | undefined): string | null {
  if (value == null) return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

export function statutoryIbsCbsRates(year: number): IbsCbsRates | null {
  if (year === 2025 || year === 2026) {
    return { ibsUf: '0.1000', ibsMun: '0.0000', cbs: '0.9000' };
  }
  if (year === 2027 || year === 2028) {
    return { ibsUf: '0.0500', ibsMun: '0.0500', cbs: null };
  }
  return null;
}

export function emptyIbsCbs(): IbsCbsCalculation {
  return { status: 'empty', reason: null, cst: null, cClassTrib: null, ...EMPTY_AMOUNTS };
}

export function blockedIbsCbs(
  cst: string | null,
  cClassTrib: string | null,
  reason: string,
): IbsCbsCalculation {
  return {
    status: 'blocked',
    reason,
    cst: clean(cst),
    cClassTrib: clean(cClassTrib),
    ...EMPTY_AMOUNTS,
  };
}

export function calculateIbsCbs(input: {
  year: number;
  lineTotal: Decimal.Value;
  icmsAmount: Decimal.Value | null;
  pisAmount: Decimal.Value | null;
  cofinsAmount: Decimal.Value | null;
  cst: string | null;
  cClassTrib: string | null;
}): IbsCbsCalculation {
  const cst = clean(input.cst);
  const cClassTrib = clean(input.cClassTrib);
  const blocked = (reason: string): IbsCbsCalculation => blockedIbsCbs(cst, cClassTrib, reason);

  if (!cst && !cClassTrib) {
    return {
      status: 'empty',
      reason: 'Informe o CST de 3 dígitos e o cClassTrib de 6 dígitos da tabela nacional do IBS e da CBS.',
      cst: null,
      cClassTrib: null,
      ...EMPTY_AMOUNTS,
    };
  }
  if (!cst || !/^\d{3}$/.test(cst)) return blocked('O CST do IBS e da CBS precisa ter 3 dígitos.');
  if (!cClassTrib || !/^\d{6}$/.test(cClassTrib)) {
    return blocked('O cClassTrib precisa ter 6 dígitos da tabela nacional do IBS e da CBS.');
  }
  if (!cClassTrib.startsWith(cst)) return blocked('O cClassTrib precisa começar com o CST do IBS e da CBS.');
  if (cst !== '000') {
    return blocked(
      'Este CST não é tributação integral. Redução, isenção e regimes específicos dependem da tabela nacional de cClassTrib, que o Kommex não embute.',
    );
  }
  if (input.icmsAmount == null || input.pisAmount == null || input.cofinsAmount == null) {
    return blocked(
      'ICMS, PIS ou COFINS deste item ainda não tem valor. A base do IBS e da CBS precisa descontar esses tributos.',
    );
  }

  const rates = statutoryIbsCbsRates(input.year);
  if (!rates) return blocked(`Não há alíquota legal de IBS e CBS publicada para ${input.year}.`);
  if (!rates.cbs) {
    return blocked(`A alíquota da CBS de ${input.year} ainda não foi publicada. O Kommex não inventa esse percentual.`);
  }

  const base = new Decimal(input.lineTotal)
    .minus(input.icmsAmount)
    .minus(input.pisAmount)
    .minus(input.cofinsAmount);
  if (base.isNeg()) return blocked('A base do IBS e da CBS ficou negativa.');

  const ibsUfAmount = money(base.mul(rates.ibsUf).div(100));
  const ibsMunAmount = money(base.mul(rates.ibsMun).div(100));
  const cbsAmount = money(base.mul(rates.cbs).div(100));
  return {
    status: 'ready',
    reason: null,
    cst,
    cClassTrib,
    base: money(base),
    ibsUfRate: rates.ibsUf,
    ibsUfAmount,
    ibsMunRate: rates.ibsMun,
    ibsMunAmount,
    ibsAmount: money(new Decimal(ibsUfAmount).plus(ibsMunAmount)),
    cbsRate: rates.cbs,
    cbsAmount,
  };
}

export function ibsCbsXmlLine(calculation: IbsCbsCalculation): IbsCbsXmlLine | null {
  if (
    calculation.status !== 'ready' ||
    !calculation.cst ||
    !calculation.cClassTrib ||
    !calculation.base ||
    !calculation.ibsUfRate ||
    !calculation.ibsUfAmount ||
    !calculation.ibsMunRate ||
    !calculation.ibsMunAmount ||
    !calculation.ibsAmount ||
    !calculation.cbsRate ||
    !calculation.cbsAmount
  ) {
    return null;
  }
  return {
    cst: calculation.cst,
    cClassTrib: calculation.cClassTrib,
    base: calculation.base,
    ibsUfRate: calculation.ibsUfRate,
    ibsUfAmount: calculation.ibsUfAmount,
    ibsMunRate: calculation.ibsMunRate,
    ibsMunAmount: calculation.ibsMunAmount,
    ibsAmount: calculation.ibsAmount,
    cbsRate: calculation.cbsRate,
    cbsAmount: calculation.cbsAmount,
  };
}

export function renderIbsCbsItem(line: IbsCbsXmlLine): string {
  return `<IBSCBS><CST>${line.cst}</CST><cClassTrib>${line.cClassTrib}</cClassTrib><gIBSCBS><vBC>${line.base}</vBC><gIBSUF><pIBSUF>${line.ibsUfRate}</pIBSUF><vIBSUF>${line.ibsUfAmount}</vIBSUF></gIBSUF><gIBSMun><pIBSMun>${line.ibsMunRate}</pIBSMun><vIBSMun>${line.ibsMunAmount}</vIBSMun></gIBSMun><vIBS>${line.ibsAmount}</vIBS><gCBS><pCBS>${line.cbsRate}</pCBS><vCBS>${line.cbsAmount}</vCBS></gCBS></gIBSCBS></IBSCBS>`;
}

export function renderIbsCbsDocument(input: {
  lines: IbsCbsXmlLine[];
  year: number;
  merchandiseTotal: string;
}): { xml: string; invoiceTotal: string } {
  if (!input.lines.length) return { xml: '', invoiceTotal: money(input.merchandiseTotal) };
  const sum = (pick: (line: IbsCbsXmlLine) => string) =>
    input.lines.reduce((total, line) => total.plus(pick(line)), new Decimal(0));
  const ibsUf = sum((line) => line.ibsUfAmount);
  const ibsMun = sum((line) => line.ibsMunAmount);
  const ibs = sum((line) => line.ibsAmount);
  const cbs = sum((line) => line.cbsAmount);
  const base = sum((line) => line.base);
  const invoiceTotal = input.year >= 2027 ? money(new Decimal(input.merchandiseTotal).plus(ibs).plus(cbs)) : money(input.merchandiseTotal);
  const xml = `<IBSCBSTot><vBCIBSCBS>${money(base)}</vBCIBSCBS><gIBS><gIBSUF><vDif>0.00</vDif><vDevTrib>0.00</vDevTrib><vIBSUF>${money(ibsUf)}</vIBSUF></gIBSUF><gIBSMun><vDif>0.00</vDif><vDevTrib>0.00</vDevTrib><vIBSMun>${money(ibsMun)}</vIBSMun></gIBSMun><vIBS>${money(ibs)}</vIBS><vCredPres>0.00</vCredPres><vCredPresCondSus>0.00</vCredPresCondSus></gIBS><gCBS><vDif>0.00</vDif><vDevTrib>0.00</vDevTrib><vCBS>${money(cbs)}</vCBS><vCredPres>0.00</vCredPres><vCredPresCondSus>0.00</vCredPresCondSus></gCBS></IBSCBSTot><vNFTot>${invoiceTotal}</vNFTot>`;
  return { xml, invoiceTotal };
}
