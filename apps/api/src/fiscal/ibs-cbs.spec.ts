import { renderInfNFe, type FiscalNoteInput } from './sefaz/xml';
import {
  calculateIbsCbs,
  renderIbsCbsDocument,
  renderIbsCbsItem,
  statutoryIbsCbsRates,
  ibsCbsXmlLine,
} from './ibs-cbs';

const integral = {
  year: 2026,
  cst: '000',
  cClassTrib: '000001',
};

describe('IBS and CBS preparation', () => {
  it('uses the 2026 test rates and keeps 2027 CBS unpublished', () => {
    expect(statutoryIbsCbsRates(2026)).toEqual({ ibsUf: '0.1000', ibsMun: '0.0000', cbs: '0.9000' });
    expect(statutoryIbsCbsRates(2027)?.cbs).toBeNull();
    expect(statutoryIbsCbsRates(2033)).toBeNull();
  });

  it('subtracts known ICMS, PIS and COFINS and leaves the new taxes outside the base', () => {
    const tax = calculateIbsCbs({
      ...integral,
      lineTotal: '100.00',
      icmsAmount: '18.00',
      pisAmount: '1.65',
      cofinsAmount: '7.60',
    });
    expect(tax.status).toBe('ready');
    expect(tax.base).toBe('72.75');
    expect(tax.ibsUfAmount).toBe('0.07');
    expect(tax.ibsMunAmount).toBe('0.00');
    expect(tax.ibsAmount).toBe('0.07');
    expect(tax.cbsAmount).toBe('0.65');
  });

  it('does not treat a missing current tax as zero', () => {
    const tax = calculateIbsCbs({
      ...integral,
      lineTotal: '100.00',
      icmsAmount: null,
      pisAmount: '0.00',
      cofinsAmount: '0.00',
    });
    expect(tax.status).toBe('blocked');
    expect(tax.base).toBeNull();
  });

  it('does not invent a reduced rate for a CST other than 000', () => {
    const tax = calculateIbsCbs({
      year: 2026,
      lineTotal: '100.00',
      icmsAmount: '0.00',
      pisAmount: '0.00',
      cofinsAmount: '0.00',
      cst: '200',
      cClassTrib: '200001',
    });
    expect(tax.status).toBe('blocked');
    expect(tax.cbsAmount).toBeNull();
  });

  it('rejects a classification that does not start with the CST', () => {
    const tax = calculateIbsCbs({
      ...integral,
      cClassTrib: '200001',
      lineTotal: '10.00',
      icmsAmount: '0.00',
      pisAmount: '0.00',
      cofinsAmount: '0.00',
    });
    expect(tax.status).toBe('blocked');
    expect(tax.reason).toContain('começar com o CST');
  });

  it('builds the IBSCBS group and keeps 2026 outside the invoice total', () => {
    const tax = calculateIbsCbs({
      ...integral,
      lineTotal: '100.00',
      icmsAmount: '0.00',
      pisAmount: '0.00',
      cofinsAmount: '0.00',
    });
    const line = ibsCbsXmlLine(tax);
    expect(line).not.toBeNull();
    const item = renderIbsCbsItem(line!);
    expect(item).toContain('<CST>000</CST><cClassTrib>000001</cClassTrib>');
    expect(item).toContain('<pIBSUF>0.1000</pIBSUF><vIBSUF>0.10</vIBSUF>');
    expect(item).toContain('<pCBS>0.9000</pCBS><vCBS>0.90</vCBS>');
    expect(item).not.toContain('<IS>');
    const document = renderIbsCbsDocument({ lines: [line!], year: 2026, merchandiseTotal: '100.00' });
    expect(document.invoiceTotal).toBe('100.00');
    expect(document.xml).toContain('<vBCIBSCBS>100.00</vBCIBSCBS>');
    expect(document.xml).toContain('<vNFTot>100.00</vNFTot>');
    const later = renderIbsCbsDocument({ lines: [line!], year: 2027, merchandiseTotal: '100.00' });
    expect(later.invoiceTotal).toBe('101.00');
  });

  it('leaves the current note XML unchanged until a line carries the group', () => {
    const rendered = renderInfNFe(note());
    expect(rendered.inf).not.toContain('IBSCBS');
    const withTax = renderInfNFe({
      ...note(),
      lines: [
        {
          ...note().lines[0]!,
          ibsCbs: {
            cst: '000',
            cClassTrib: '000001',
            base: '7.44',
            ibsUfRate: '0.1000',
            ibsUfAmount: '0.01',
            ibsMunRate: '0.0000',
            ibsMunAmount: '0.00',
            ibsAmount: '0.01',
            cbsRate: '0.9000',
            cbsAmount: '0.07',
          },
        },
      ],
    });
    expect(withTax.inf).toContain('<IBSCBS><CST>000</CST>');
    expect(withTax.inf).toContain('</COFINSAliq></COFINS><IBSCBS>');
    expect(withTax.inf).toContain('<vNF>10.00</vNF>');
    expect(withTax.icms).toBe('1.80');
  });
});

function note(): FiscalNoteInput {
  return {
    kind: 'NFE',
    environment: 'HOMOLOGATION',
    accessKey: '35261099999999000191550010000000071123456780',
    series: '1',
    number: 7,
    emittedAt: '2026-10-27T10:00:00-03:00',
    crt: '3',
    nature: 'Venda de mercadoria',
    issuer: {
      document: '99999999000191',
      name: 'Empresa Teste',
      stateRegistration: '123456789',
      street: 'Rua A',
      number: '10',
      district: 'Centro',
      city: 'Sao Paulo',
      cityCode: '3550308',
      state: 'SP',
      zipCode: '01001000',
      phone: null,
    },
    customer: null,
    interstate: false,
    lines: [
      {
        code: 'SKU',
        name: 'Item',
        ncm: '12345678',
        cfop: '5102',
        unit: 'UN',
        quantity: '1.0000',
        unitPrice: '10.00',
        lineTotal: '10.00',
        originCode: '0',
        icmsCst: '00',
        icmsCsosn: null,
        icmsRate: '18',
        pisCst: '01',
        pisRate: '1.65',
        cofinsCst: '01',
        cofinsRate: '7.6',
      },
    ],
    total: '10.00',
    cscId: null,
    cscToken: null,
  };
}
