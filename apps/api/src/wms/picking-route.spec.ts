import { orderPickingStops } from './picking-route';

describe('orderPickingStops', () => {
  it('walks addresses in code order and leaves items without a location at the end', () => {
    const ordered = orderPickingStops([
      { sku: 'C', locationCode: null },
      { sku: 'B', locationCode: 'B-02-01' },
      { sku: 'A', locationCode: 'A-10-01' },
      { sku: 'D', locationCode: 'A-02-01' },
    ]);

    expect(ordered.map((item) => item.sku)).toEqual(['D', 'A', 'B', 'C']);
  });

  it('at the same address, picks the earlier expiry and then the heavier item', () => {
    const ordered = orderPickingStops([
      { sku: 'light', locationCode: 'A-01', expiresOn: '2026-12-01', sortWeight: 1 },
      { sku: 'soon', locationCode: 'A-01', expiresOn: '2026-01-01', sortWeight: 1 },
      { sku: 'heavy', locationCode: 'A-01', expiresOn: '2026-12-01', sortWeight: 16 },
    ]);

    expect(ordered.map((item) => item.sku)).toEqual(['soon', 'heavy', 'light']);
  });
});
