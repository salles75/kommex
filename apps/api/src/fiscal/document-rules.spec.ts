import { assertFiscalData, assertFiscalTransition, orderFiscalStatus } from './document-rules';

describe('fiscal document rules', () => {
  it('does not treat a rejected document as authorized', () => {
    expect(() => assertFiscalTransition('SUBMITTED', 'REJECTED')).not.toThrow();
    expect(() => assertFiscalTransition('REJECTED', 'AUTHORIZED')).toThrow(/cannot move/);
  });

  it('requires the customer document only on NF-e', () => {
    expect(() =>
      assertFiscalData({
        kind: 'NFCE',
        organizationDocument: '123',
        branchState: 'SP',
        branchCity: 'Campinas',
        lines: [{ ncm: '12345678', cfop: '5102', name: 'Item' }],
      }),
    ).not.toThrow();
    expect(() =>
      assertFiscalData({
        kind: 'NFE',
        organizationDocument: '123',
        branchState: 'SP',
        branchCity: 'Campinas',
        customerDocument: null,
        lines: [{ ncm: '12345678', cfop: '5102', name: 'Item' }],
      }),
    ).toThrow(/customer.document/);
  });

  it('marks the order partial until every item is authorized', () => {
    const status = orderFiscalStatus(new Map([['a', 1]]), new Map([['a', 2]]));
    expect(status).toBe('PARTIAL');
  });
});
