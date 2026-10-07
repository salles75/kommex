import { priceFromMarkup } from './markup';

describe('price from markup', () => {
  it('adds the percentage on top of the cost', () => {
    expect(priceFromMarkup('10', '50')).toBe('15.0000');
  });

  it('keeps the cost when the markup is zero', () => {
    expect(priceFromMarkup('10.5', '0')).toBe('10.5000');
  });

  it('rounds the sale price to four decimal places', () => {
    expect(priceFromMarkup('9.99', '10')).toBe('10.9890');
  });
});