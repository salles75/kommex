import { applySettlement, splitInstallments } from './titles';

describe('titles', () => {
  it('puts the remainder on the last installment', () => {
    const parts = splitInstallments('10.00', 3).map((part) => part.toFixed(2));
    expect(parts).toEqual(['3.33', '3.33', '3.34']);
    expect(parts.reduce((sum, part) => sum + Number(part), 0)).toBe(10);
  });

  it('refuses a settlement above the balance', () => {
    expect(() => applySettlement('10', '10.01')).toThrow(/open balance/);
  });

  it('marks the title paid when the balance reaches zero', () => {
    expect(applySettlement('10', '10').status).toBe('PAID');
  });
});
