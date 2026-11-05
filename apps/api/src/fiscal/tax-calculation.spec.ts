import { calculateDifal, calculateTaxSnapshot } from './tax-calculation';

describe('fiscal tax snapshot', () => {
  it('calculates explicit rates over the net merchandise line', () => {
    const snapshot = calculateTaxSnapshot({
      quantity: '3',
      unitPrice: '19.995',
      icmsRate: '18',
      pisRate: '1.65',
      cofinsRate: '7.6',
    });
    expect(snapshot.lineTotal.toFixed(2)).toBe('59.99');
    expect(snapshot.taxBase.toFixed(2)).toBe('59.99');
    expect(snapshot.icmsAmount?.toFixed(2)).toBe('10.80');
    expect(snapshot.pisAmount?.toFixed(2)).toBe('0.99');
    expect(snapshot.cofinsAmount?.toFixed(2)).toBe('4.56');
  });

  it('does not assume a missing rate is zero', () => {
    const snapshot = calculateTaxSnapshot({ quantity: '1', unitPrice: '100', icmsRate: '0' });
    expect(snapshot.icmsAmount?.toFixed(2)).toBe('0.00');
    expect(snapshot.pisRate).toBeNull();
    expect(snapshot.pisAmount).toBeNull();
  });

  it('calculates DIFAL as the spread between destination and origin rates', () => {
    expect(calculateDifal({ taxBase: '100', originRate: '7', destinationRate: '18' })?.toFixed(2)).toBe(
      '11.00',
    );
    expect(calculateDifal({ taxBase: '100', originRate: '18', destinationRate: null })).toBeNull();
  });
});
