import { allocatePickingLines } from './allocate-pick';

describe('allocatePickingLines', () => {
  it('takes the lot that expires first and leaves the rest for later', () => {
    const lines = allocatePickingLines(
      [
        {
          productId: 'product-1',
          quantity: '5',
          sku: 'SKU-1',
          ean: null,
          grossWeight: '1',
          fallbackLocationId: null,
          fallbackLocationCode: null,
        },
      ],
      [
        {
          productId: 'product-1',
          locationId: 'loc-b',
          locationCode: 'B-01',
          lotCode: 'LOTE-B',
          expiresOn: '2026-06-01',
          quantity: '10',
          receivedAt: new Date('2026-01-02'),
        },
        {
          productId: 'product-1',
          locationId: 'loc-a',
          locationCode: 'A-01',
          lotCode: 'LOTE-A',
          expiresOn: '2026-01-15',
          quantity: '2',
          receivedAt: new Date('2026-01-01'),
        },
      ],
    );

    expect(lines.map((line) => ({ lot: line.lotCode, quantity: line.quantity }))).toEqual([
      { lot: 'LOTE-A', quantity: '2.0000' },
      { lot: 'LOTE-B', quantity: '3.0000' },
    ]);
  });
});
