import { renderNfceDanfe, type NfceReceipt } from './nfce-danfe';

const model: NfceReceipt = {
  issuer: {
    name: 'Kommex Alimentos Ltda',
    document: '99999999000191',
    stateRegistration: '123456789',
    street: 'Rua das Flores',
    number: '100',
    district: 'Centro',
    city: 'Sao Paulo',
    state: 'SP',
    zipCode: '01001000',
    phone: '1133334444',
  },
  consumer: null,
  number: 1,
  series: '1',
  emittedAt: new Date('2026-10-27T15:00:00.000Z'),
  accessKey: '35261099999999000191650010000000011123456789',
  protocol: 'SANDBOX-teste',
  authorized: true,
  testDocument: true,
  consultUrl: 'https://www.homologacao.nfce.fazenda.sp.gov.br/qrcode',
  qrPayload: 'https://www.homologacao.nfce.fazenda.sp.gov.br/qrcode?p=35261099999999000191650010000000011123456789|2|2|1|abc',
  items: [
    {
      code: 'SKU-1',
      name: 'Item de teste fiscal',
      ean: '7890000000000',
      unit: 'UN',
      quantity: '2',
      unitPrice: '5',
      lineTotal: '10.00',
      },
  ],
  itemQuantity: '2',
  productTotal: '10.00',
  discount: '0',
  otherExpenses: '0',
  total: '10.00',
  payments: [{ label: '01 - Dinheiro', amount: '10.00' }],
  change: '0',
  taxTotal: null,
};

function pdfText(pdf: Buffer): string {
  const raw = pdf.toString('latin1');
  return [...raw.matchAll(/<([0-9A-Fa-f]+)>/g)]
    .map((match) => Buffer.from(match[1] ?? '', 'hex').toString('latin1'))
    .join('');
}

describe('DANFE NFC-e', () => {
  it('prints the registered company on the consumer receipt', async () => {
    const pdf = await renderNfceDanfe(model);
    const text = pdfText(pdf);
    expect(pdf.toString('latin1').startsWith('%PDF')).toBe(true);
    expect(text).toContain('KOMMEX ALIMENTOS LTDA');
    expect(text).toContain('Item de teste fiscal');
    expect(text).toContain('NÃO IDENTIFICADO');
    expect(text).toContain('01 - Dinheiro');
    expect(text).toContain('DOCUMENTO SEM VALOR FISCAL');
    expect(text).toContain('SEM VALOR FISCAL');
    expect(text).not.toContain('SUA EMPRESA');
    expect(text).not.toContain('TORNEIRA');
  });
});
