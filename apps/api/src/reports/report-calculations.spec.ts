import { commissionAmount } from './report-calculations';

describe('report calculations', () => {
  it('rounds commission as money using decimal arithmetic', () => {
    expect(commissionAmount('999.99', '2.5').toFixed(2)).toBe('25.00');
    expect(commissionAmount('0.10', '1').toFixed(2)).toBe('0.00');
  });
});
