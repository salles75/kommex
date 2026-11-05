import { averageTicket, commissionAmount, periodChangePercent } from './report-calculations';

describe('report calculations', () => {
  it('rounds commission as money using decimal arithmetic', () => {
    expect(commissionAmount('999.99', '2.5').toFixed(2)).toBe('25.00');
    expect(commissionAmount('0.10', '1').toFixed(2)).toBe('0.00');
  });

  it('divides the confirmed total by the confirmed count', () => {
    expect(averageTicket('100', 3)?.toFixed(2)).toBe('33.33');
    expect(averageTicket('10', 0)).toBeNull();
  });

  it('compares the current total with the previous window', () => {
    expect(periodChangePercent('150', '100')?.toFixed(2)).toBe('50.00');
    expect(periodChangePercent('50', '100')?.toFixed(2)).toBe('-50.00');
    expect(periodChangePercent('10', '0')).toBeNull();
  });
});
