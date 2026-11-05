import {
  applySandboxStandIn,
  assertCorrectionAllowed,
  assertFiscalData,
  assertFiscalKind,
  assertFiscalTransition,
  assertNfceAmount,
  nfeOperationGaps,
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

  it('keeps the counter sale on NFC-e and the backoffice sale on NF-e', () => {
    expect(() =>
      assertFiscalKind({
        kind: 'NFCE',
        channel: 'COUNTER',
        carrierName: null,
        customer: { taxPayerType: 'NON_CONTRIBUTOR' },
      }),
    ).not.toThrow();
    expect(() =>
      assertFiscalKind({
        kind: 'NFCE',
        channel: 'ORDER',
        carrierName: null,
        customer: null,
      }),
    ).toThrow(/NF-e/);
    expect(() =>
      assertFiscalKind({
        kind: 'NFCE',
        channel: 'COUNTER',
        carrierName: 'Correios',
        customer: null,
      }),
    ).toThrow(/NFC-e não pode ser despachada/);
    expect(
      nfeOperationGaps({
        channel: 'ORDER',
        carrierName: null,
        interstate: true,
        customer: { taxPayerType: 'NON_CONTRIBUTOR', stateRegistration: null },
        lines: [{ icmsRate: '12', icmsDestinationRate: null }],
      }),
    ).toEqual(['transportadora', 'alíquotas de DIFAL (ICMS de origem e ICMS interno de destino)']);
  });

  it('refuses a correction letter on NFC-e', () => {
    expect(() => assertCorrectionAllowed('NFCE', 'AUTHORIZED')).toThrow(/carta de correção/i);
    expect(() => assertCorrectionAllowed('NFE', 'AUTHORIZED')).not.toThrow();
  });

  it('sends an interstate counter customer to NF-e and blocks an NFC-e over the state limit', () => {
    expect(() =>
      assertFiscalKind({
        kind: 'NFCE',
        channel: 'COUNTER',
        carrierName: null,
        customer: { taxPayerType: 'NON_CONTRIBUTOR' },
        customerState: 'RJ',
        issuerState: 'SP',
      }),
    ).toThrow(/outro estado/);
    expect(() =>
      assertNfceAmount({
        kind: 'NFCE',
        total: '10000.01',
        maxAmount: '10000',
        contingencyMaxAmount: '200000',
        contingency: false,
      }),
    ).toThrow(/limite da NFC-e/);
    expect(() =>
      assertNfceAmount({
        kind: 'NFCE',
        total: '150000',
        maxAmount: '10000',
        contingencyMaxAmount: '200000',
        contingency: true,
      }),
    ).not.toThrow();
  });
});
