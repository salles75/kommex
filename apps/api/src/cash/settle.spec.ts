import { settleSale, expectedDrawerCash } from './settle';

describe('counter settlement', () => {
  it('gives change only from cash and covers the total', () => {
    const result = settleSale({
      channel: 'COUNTER',
      paymentMode: 'CASH',
      total: '10.0000',
      tenders: [
        { method: 'PIX', amount: '4.0000' },
        { method: 'CASH', amount: '10.0000' },
      ],
    });
    expect(result.change.toFixed(4)).toBe('4.0000');
    expect(result.financed.toFixed(4)).toBe('0.0000');
  });

  it('refuses a short counter cash sale', () => {
    expect(() =>
      settleSale({
        channel: 'COUNTER',
        paymentMode: 'CASH',
        total: '10',
        tenders: [{ method: 'PIX', amount: '4' }],
      }),
    ).toThrow(/paid in full/);
  });

  it('refuses an order marked cash when nothing was received', () => {
    expect(() =>
      settleSale({
        channel: 'ORDER',
        paymentMode: 'CASH',
        total: '10',
        tenders: [],
      }),
    ).toThrow(/paid in full/);
  });

  it('finances the uncovered balance of a credit sale', () => {
    const result = settleSale({
      channel: 'ORDER',
      paymentMode: 'CREDIT',
      total: '100',
      tenders: [{ method: 'CASH', amount: '20' }],
    });
    expect(result.financed.toFixed(4)).toBe('80.0000');
  });

  it('keeps the drawer equal to opening, supply, cash and change', () => {
    const expected = expectedDrawerCash({
      opening: '100',
      supplies: '20',
      withdrawals: '30',
      cashTendered: '50',
      changeGiven: '5',
    });
    expect(expected.toFixed(4)).toBe('135.0000');
  });
});
