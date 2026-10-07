import { pickQuantityBreak } from './quantity-break';

describe('quantity breaks', () => {
  const breaks = [
    { minQuantity: '12', price: '8' },
    { minQuantity: '48', price: '7' },
  ];

  it('keeps the list price below the first tier', () => {
    expect(pickQuantityBreak('10', breaks, '11').toFixed(4)).toBe('10.0000');
  });

  it('uses the highest tier the quantity reaches', () => {
    expect(pickQuantityBreak('10', breaks, '48').toFixed(4)).toBe('7.0000');
  });
});
