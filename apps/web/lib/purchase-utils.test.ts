import { describe, expect, it } from 'vitest';

import {
  buildPurchaseOrderPayload,
  calculatePurchaseEstimate,
  hasDuplicateProducts,
} from './purchase-utils';

describe('purchase order helpers', () => {
  it('builds the exact create payload and omits blank notes', () => {
    expect(
      buildPurchaseOrderPayload({
        supplierId: ' supplier-1 ',
        warehouseId: 'warehouse-1',
        idempotencyKey: 'request-1',
        notes: ' ',
        items: [{ productId: 'product-1', quantity: '2.5', unitCost: '12,40' }],
      }),
    ).toEqual({
      supplierId: 'supplier-1',
      warehouseId: 'warehouse-1',
      idempotencyKey: 'request-1',
      items: [{ productId: 'product-1', quantity: 2.5, unitCost: 12.4 }],
    });
  });

  it('detects duplicate selected products', () => {
    const items = [
      { productId: 'product-1', quantity: '1', unitCost: '10' },
      { productId: 'product-1', quantity: '2', unitCost: '11' },
    ];
    expect(hasDuplicateProducts(items)).toBe(true);
    expect(() =>
      buildPurchaseOrderPayload({
        supplierId: 'supplier-1',
        warehouseId: 'warehouse-1',
        idempotencyKey: 'request-1',
        notes: '',
        items,
      }),
    ).toThrow('O mesmo produto não pode ser repetido.');
  });

  it('calculates a non-authoritative estimate from draft values', () => {
    expect(
      calculatePurchaseEstimate([
        { productId: 'product-1', quantity: '2', unitCost: '10.50' },
        { productId: 'product-2', quantity: '3', unitCost: '4,25' },
      ]),
    ).toBe(33.75);
  });

  it('rejects a blank unit cost instead of coercing it to zero', () => {
    expect(() =>
      buildPurchaseOrderPayload({
        supplierId: 'supplier-1',
        warehouseId: 'warehouse-1',
        idempotencyKey: 'request-1',
        notes: '',
        items: [{ productId: 'product-1', quantity: '1', unitCost: '' }],
      }),
    ).toThrow('Informe custos unitários válidos.');
  });
});
