import Decimal from 'decimal.js';
import { confirmedCreditAvailable, creditAllowsOrder } from './credit.policy';

describe('credit policy', () => {
  it('treats a null limit as unlimited', () => {
    expect(confirmedCreditAvailable(null, 900)).toBeNull();
    expect(creditAllowsOrder(null, 900)).toBe(true);
  });

  it('allows an order that fits the remaining limit', () => {
    const available = confirmedCreditAvailable(100, 40);
    expect(available?.toFixed(2)).toBe('60.00');
    expect(creditAllowsOrder(available, 60)).toBe(true);
  });

  it('blocks an order that exceeds remaining credit', () => {
    const available = confirmedCreditAvailable(100, 40);
    expect(creditAllowsOrder(available, 61)).toBe(false);
  });

  it('allows using the last remaining credit unit', () => {
    expect(creditAllowsOrder(new Decimal(80), 80)).toBe(true);
  });
});
