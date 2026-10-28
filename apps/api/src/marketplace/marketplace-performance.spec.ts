import { MarketplacePerformanceService } from './marketplace-performance';

describe('precificador do marketplace', () => {
  const service = new MarketplacePerformanceService({} as never);

  it('desconta tarifa clássica, imposto e custo', () => {
    const result = service.preview({
      channel: 'MERCADO_LIVRE',
      price: '100',
      cost: '40',
      taxPercent: '10',
      listingType: 'gold_special',
    });
    expect(result.feeAmount).toBe('14.00');
    expect(result.taxAmount).toBe('10.00');
    expect(result.profit).toBe('36.00');
    expect(result.marginPercent).toBe('36.00');
    expect(result.beforeFee).toBe(false);
  });

  it('deixa a tarifa da Amazon de fora e avisa', () => {
    const result = service.preview({
      channel: 'AMAZON',
      price: '100',
      cost: '40',
      taxPercent: '10',
    });
    expect(result.feeAmount).toBeNull();
    expect(result.profit).toBe('50.00');
    expect(result.beforeFee).toBe(true);
    expect(result.notice.length).toBeGreaterThan(0);
  });
});
