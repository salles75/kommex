import { renderInfNFe, type FiscalNoteInput } from './sefaz/xml';
import { returnNoteRule, selectReturnReference, statesAreInterstate } from './return-note';

describe('return fiscal note', () => {
  it('uses the entrada CFOP for a sale return and the saída CFOP for a purchase return', () => {
    expect(returnNoteRule('SALE', false)).toMatchObject({ cfop: '1202', direction: 'ENTRADA' });
    expect(returnNoteRule('SALE', true)).toMatchObject({ cfop: '2202', direction: 'ENTRADA' });
    expect(returnNoteRule('PURCHASE', false)).toMatchObject({ cfop: '5202', direction: 'SAIDA' });
    expect(returnNoteRule('PURCHASE', true)).toMatchObject({ cfop: '6202', direction: 'SAIDA' });
    expect(statesAreInterstate('SP', 'sp')).toBe(false);
    expect(statesAreInterstate('SP', 'RJ')).toBe(true);
    expect(statesAreInterstate('SP', '')).toBeNull();
  });

  it('references only an original note that covers the returned items', () => {
    const key = '3'.repeat(44);
    const chosen = selectReturnReference(
      [
        {
          id: 'newer',
          accessKey: key,
          items: [{ productId: 'p1', quantity: '2' }],
        },
        {
          id: 'older',
          accessKey: '1'.repeat(44),
          items: [{ productId: 'p1', quantity: '1' }],
        },
      ],
      [{ productId: 'p1', quantity: '2' }],
    );
    expect(chosen).toEqual({ id: 'newer', accessKey: key });
    expect(
      selectReturnReference([{ id: 'a', accessKey: null, items: [] }], [{ productId: 'p1', quantity: '1' }]),
    ).toHaveProperty('error');
  });

  it('writes the return finality, the original key and does not charge the merchandise again', () => {
    const key = '3'.repeat(44);
    const rendered = renderInfNFe({
      ...note(),
      purpose: 'SALE_RETURN',
      referencedAccessKey: key,
      nature: 'Devolução de venda de mercadoria',
      lines: [{ ...note().lines[0]!, cfop: '1202' }],
    });
    expect(rendered.inf).toContain('<finNFe>4</finNFe>');
    expect(rendered.inf).toContain('<tpNF>0</tpNF>');
    expect(rendered.inf).toContain(`<NFref><refNFe>${key}</refNFe></NFref>`);
    expect(rendered.inf).toContain('<CFOP>1202</CFOP>');
    expect(rendered.inf).toContain('<tPag>90</tPag><vPag>0.00</vPag>');
    expect(rendered.inf).toContain(`Devolucao referente a NF-e ${key}`);
  });
});

function note(): FiscalNoteInput {
  return {
    kind: 'NFE',
    environment: 'HOMOLOGATION',
    accessKey: '35261099999999000191550010000000071123456780',
    series: '1',
    number: 8,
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
    customer: {
      document: '12345678901',
      name: 'Cliente',
      stateRegistration: null,
      street: 'Rua B',
      number: '20',
      district: 'Centro',
      city: 'Sao Paulo',
      cityCode: '3550308',
      state: 'SP',
      zipCode: '01001000',
      phone: null,
      taxPayerType: 'NON_CONTRIBUTOR',
    },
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
