import { applyChannelProfit, previewSalePrice, quoteProfit } from './profit';

describe('sale profit', () => {
  it('subtracts the cost from the unit price and from the line', () => {
    expect(quoteProfit('15', '10', 2)).toEqual({
      unitProfit: '5.00',
      lineProfit: '10.00',
      belowCost: false,
    });
  });

  it('marks a sale below cost as a loss', () => {
    expect(quoteProfit('8', '10')).toMatchObject({ unitProfit: '-2.00', belowCost: true });
  });

  it('leaves the profit blank when the product has no cost', () => {
    expect(quoteProfit('15', null)).toEqual({
      unitProfit: null,
      lineProfit: null,
      belowCost: false,
    });
  });

  it('suggests the sale price from cost and markup', () => {
    expect(
      previewSalePrice({ cost: '10', markupPercent: '50', price: '99', minimumPrice: null }),
    ).toMatchObject({
      salePrice: '15.00',
      fromMarkup: true,
      profit: '5.00',
      belowCost: false,
      belowMinimum: false,
    });
  });

  it('keeps the typed price when there is no markup', () => {
    expect(
      previewSalePrice({ cost: '10', markupPercent: null, price: '12', minimumPrice: '13' }),
    ).toMatchObject({
      salePrice: '12.00',
      fromMarkup: false,
      profit: '2.00',
      belowMinimum: true,
    });
  });

  it('compares what the channel pays with the product cost', () => {
    expect(applyChannelProfit('70.00', '80')).toEqual({
      cost: '80.00',
      profit: '-10.00',
      belowCost: true,
    });
    expect(applyChannelProfit(null, '80')).toEqual({
      cost: '80.00',
      profit: null,
      belowCost: false,
    });
  });
});
