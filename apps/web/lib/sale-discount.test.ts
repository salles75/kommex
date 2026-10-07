import { describe, expect, it } from 'vitest';

import { appliedDiscountPercent, discountCap, estimateUnit, quoteListPrice } from './sale-discount';

const lists = [
  {
    id: 'list-default',
    status: 'ACTIVE',
    validFrom: null,
    validTo: null,
    isDefault: true,
    maxDiscountPercent: 5,
    items: [{ productId: 'p1', price: 80 }],
  },
  {
    id: 'list-customer',
    status: 'ACTIVE',
    validFrom: null,
    validTo: null,
    isDefault: false,
    maxDiscountPercent: null,
    items: [{ productId: 'p1', price: 70 }],
  },
];

describe('sale discount', () => {
  it('uses the product cap when no price list applies', () => {
    expect(discountCap(null, 10)).toBe(10);
    expect(discountCap(null, null)).toBe(0);
  });

  it('lets the price list cap replace the product cap', () => {
    expect(discountCap(0, 20)).toBe(0);
    expect(discountCap(15, 5)).toBe(15);
  });

  it('stops the stacked discount at the cap', () => {
    expect(appliedDiscountPercent(10, 10, 10)).toBe(10);
    expect(appliedDiscountPercent(10, 10, 20)).toBeCloseTo(19);
  });

  it('keeps the unit price at the minimum', () => {
    expect(estimateUnit(100, 20, 0, 20, 90)).toBe(90);
  });

  it('prefers the customer list and falls back to the product cap when the list has none', () => {
    const quote = quoteListPrice({
      productId: 'p1',
      productPrice: 100,
      productMaxDiscountPercent: 12,
      lists,
      customerPriceListId: 'list-customer',
      today: '2026-10-04',
    });
    expect(quote).toEqual({ listPrice: 70, cap: 12 });
  });

  it('prices the counter from the list markup, using cost when it exists', () => {
    const quote = quoteListPrice({
      productId: 'p1',
      productPrice: 100,
      productCost: 10,
      productMaxDiscountPercent: 12,
      lists: [{ ...lists[0], markupPercent: 100, items: [] }],
      customerPriceListId: null,
      today: '2026-10-04',
    });
    expect(quote.listPrice).toBe(20);
  });

  it('uses the latest list when none is the default', () => {
    const quote = quoteListPrice({
      productId: 'p1',
      productPrice: 15,
      productCost: null,
      productMaxDiscountPercent: null,
      lists: [
        {
          id: 'older',
          status: 'ACTIVE',
          validFrom: null,
          validTo: null,
          isDefault: false,
          maxDiscountPercent: null,
          markupPercent: 0,
          updatedAt: '2026-10-01T00:00:00.000Z',
          items: [],
        },
        {
          id: 'newer',
          status: 'ACTIVE',
          validFrom: null,
          validTo: null,
          isDefault: false,
          maxDiscountPercent: null,
          markupPercent: 100,
          updatedAt: '2026-10-04T00:00:00.000Z',
          items: [],
        },
      ],
      customerPriceListId: null,
      today: '2026-10-04',
    });
    expect(quote.listPrice).toBe(30);
  });

  it('uses the default list when the customer has none', () => {
    const quote = quoteListPrice({
      productId: 'p1',
      productPrice: 100,
      productMaxDiscountPercent: 12,
      lists,
      customerPriceListId: null,
      today: '2026-10-04',
    });
    expect(quote).toEqual({ listPrice: 80, cap: 5 });
  });
});
