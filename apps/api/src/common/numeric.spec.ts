import { money, percentageOf, quantityDecimal, unitDecimal } from './numeric';

describe('numeric policy', () => {
  it('rounds financial values half up to two decimal places', () => {
    expect(money('1.005').toFixed(2)).toBe('1.01');
    expect(money('10.994').toFixed(2)).toBe('10.99');
  });

  it('keeps unit prices and quantities at four decimal places', () => {
    expect(unitDecimal('1.23456').toFixed(4)).toBe('1.2346');
    expect(quantityDecimal('9.87654').toFixed(4)).toBe('9.8765');
  });

  it('calculates percentages without binary floating point', () => {
    expect(percentageOf('199.99', '17.5').toFixed(2)).toBe('35.00');
  });
});
