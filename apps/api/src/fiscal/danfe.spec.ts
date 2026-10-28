import { encodeCode128C, renderDanfe, type DanfeModel } from './danfe';

const model: DanfeModel = {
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
  recipient: {
    name: 'Cliente Teste',
    document: '12345678901',
    stateRegistration: null,
    street: 'Avenida Paulista',
    number: '1000',
    district: 'Bela Vista',
    city: 'Sao Paulo',
    state: 'SP',
    zipCode: '01310100',
    phone: null,
  },
  number: 1,
  series: '1',
  emittedAt: new Date('2026-10-27T15:00:00.000Z'),
  operation: 'SAIDA',
  nature: 'Venda de mercadoria',
  accessKey: '35261099999999000191550010000000011123456789',
  protocol: 'SANDBOX-teste',
  environment: 'HOMOLOGATION',
  authorized: true,
  testDocument: true,
  orderNumber: 'PV-000003',
  carrierName: null,
  freightAmount: '0',
  productTotal: '20.00',
  icmsBase: null,
  icmsAmount: null,
  invoices: [],
  items: [
    {
      code: 'SKU-1',
      name: 'Item de teste fiscal',
      ncm: '00000000',
      cst: '00',
      cfop: '5102',
      unit: 'UN',
      quantity: '2',
      unitPrice: '10',
      lineTotal: '20.00',
      icmsBase: null,
      icmsAmount: null,
      icmsRate: null,
    },
  ],
  extra: null,
};

describe('DANFE', () => {
  it('encodes an even digit string as code 128 set C', () => {
    const codes = encodeCode128C('35261099999999000191550010000000011123456789');
    expect(codes[0]).toBe(105);
    expect(codes.at(-1)).toBe(106);
    expect(codes).toHaveLength(25);
  });

  it('prints the registered company and keeps the internet sample out of the file', async () => {
    const pdf = await renderDanfe(model);
    const raw = pdf.toString('latin1');
    const text = [...raw.matchAll(/<([0-9A-Fa-f]+)>/g)]
      .map((match) => Buffer.from(match[1] ?? '', 'hex').toString('latin1'))
      .join('');
    expect(raw.startsWith('%PDF')).toBe(true);
    expect(text).toContain('Kommex Alimentos Ltda');
    expect(text).toContain('Cliente Teste');
    expect(text).toContain('PV-000003');
    expect(text).toContain('DOCUMENTO SEM VALOR FISCAL');
    expect(text).not.toContain('COMERCIO VAREJISTA EXEMPLO');
    expect(text).not.toContain('bling.com.br');
  });

  it('marks a draft mirror as a forecast without a fiscal number', async () => {
    const pdf = await renderDanfe({ ...model, draft: true, number: null, accessKey: null, protocol: null });
    const raw = pdf.toString('latin1');
    const text = [...raw.matchAll(/<([0-9A-Fa-f]+)>/g)]
      .map((match) => Buffer.from(match[1] ?? '', 'hex').toString('latin1'))
      .join('');
    expect(text).toContain('PRÉVIA');
    expect(text).toContain('PREVISÃO DE FATURAMENTO');
    expect(text).toContain('SEM VALOR FISCAL');
    expect(text).not.toContain('ABC71');
    expect(text).not.toContain('999999999');
  });
});
