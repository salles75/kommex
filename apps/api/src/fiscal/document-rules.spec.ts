import {
  applySandboxStandIn,
  assertFiscalData,
  assertFiscalTransition,
  orderFiscalStatus,
} from './document-rules';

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

  it('fills only the missing fields on a test note', () => {
    const stood = applySandboxStandIn({
      kind: 'NFE',
      organizationDocument: null,
      branchState: 'RJ',
      branchCity: null,
      customerDocument: null,
      interstate: false,
      lines: [{ ncm: null, cfop: '5102', name: 'Item' }],
    });
    expect(stood.filled).toEqual(['organization.document', 'branch.city', 'customer.document', 'items.0.ncm']);
    expect(stood.branchState).toBe('RJ');
    expect(stood.lines[0]?.cfop).toBe('5102');
    expect(() =>
      assertFiscalData({
        kind: 'NFE',
        organizationDocument: stood.organizationDocument,
        branchState: stood.branchState,
        branchCity: stood.branchCity,
        customerDocument: stood.customerDocument,
        lines: stood.lines,
      }),
    ).not.toThrow();
  });

  it('marks the order partial until every item is authorized', () => {
    const status = orderFiscalStatus(new Map([['a', 1]]), new Map([['a', 2]]));
    expect(status).toBe('PARTIAL');
  });
});
