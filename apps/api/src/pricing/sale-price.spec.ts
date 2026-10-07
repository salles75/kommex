import { HttpStatus } from '@nestjs/common';
import { DomainError } from '../common/http';
import { decideSaleUnitPrice, quoteSaleUnitPrice, stackedDiscountUnitPrice } from './sale-price';

describe('sale unit price', () => {
  it('uses the resolved price when no override is sent', () => {
    const decision = decideSaleUnitPrice({
      canOverrideDiscount: false,
      resolvedUnitPrice: 100,
      minimumPrice: 50,
      maxDiscountPercent: 0,
      productId: 'p1',
    });
    expect(decision.unitPrice.toNumber()).toBe(100);
    expect(decision.authorizedOverride).toBe(false);
  });

  it('allows a member discount within the cap', () => {
    const decision = decideSaleUnitPrice({
      canOverrideDiscount: false,
      resolvedUnitPrice: 100,
      requestedUnitPrice: 90,
      minimumPrice: 50,
      maxDiscountPercent: 10,
      productId: 'p1',
    });
    expect(decision.unitPrice.toNumber()).toBe(90);
    expect(decision.authorizedOverride).toBe(false);
  });

  it('rejects a member discount above the cap', () => {
    try {
      decideSaleUnitPrice({
        canOverrideDiscount: false,
        resolvedUnitPrice: 100,
        requestedUnitPrice: 80,
        minimumPrice: 50,
        maxDiscountPercent: 0,
        productId: 'p1',
      });
      throw new Error('expected DomainError');
    } catch (error) {
      expect(error).toBeInstanceOf(DomainError);
      expect(error).toMatchObject({
        status: HttpStatus.FORBIDDEN,
        errorCode: 'DISCOUNT_UNAUTHORIZED',
      });
    }
  });

  it('lets an admin authorize a discount above the cap', () => {
    const decision = decideSaleUnitPrice({
      canOverrideDiscount: true,
      resolvedUnitPrice: 100,
      requestedUnitPrice: 80,
      minimumPrice: 50,
      maxDiscountPercent: 0,
      productId: 'p1',
    });
    expect(decision.authorizedOverride).toBe(true);
    expect(decision.discountPercent.toNumber()).toBe(20);
  });

  it('stacks item and sale discounts without passing the cap', () => {
    const priced = stackedDiscountUnitPrice({
      listUnitPrice: 100,
      itemPercent: 10,
      orderPercent: 10,
      maxDiscountPercent: 10,
    });
    expect(priced.unitPrice.toNumber()).toBe(90);
    expect(priced.limited).toBe(true);
  });

  it('applies the item discount and the sale discount when the cap allows both', () => {
    const priced = stackedDiscountUnitPrice({
      listUnitPrice: 100,
      itemPercent: 10,
      orderPercent: 10,
      maxDiscountPercent: 20,
    });
    expect(priced.unitPrice.toNumber()).toBe(81);
    expect(priced.limited).toBe(false);
  });

  it('keeps the discounted price at the product minimum', () => {
    const priced = stackedDiscountUnitPrice({
      listUnitPrice: 100,
      itemPercent: 20,
      orderPercent: 0,
      maxDiscountPercent: 20,
      minimumPrice: 90,
    });
    expect(priced.unitPrice.toNumber()).toBe(90);
    expect(priced.limited).toBe(true);
  });

  it('applies a sale discount above the cap when the operator can authorize it', () => {
    const priced = quoteSaleUnitPrice({
      catalogUnitPrice: 100,
      orderPercent: 10,
      maxDiscountPercent: 0,
      minimumPrice: null,
      canOverrideDiscount: true,
    });
    expect(priced.unitPrice.toNumber()).toBe(90);
    expect(priced.limited).toBe(false);
  });

  it('keeps a sale discount inside the cap when the operator cannot authorize more', () => {
    const priced = quoteSaleUnitPrice({
      catalogUnitPrice: 100,
      orderPercent: 10,
      maxDiscountPercent: 0,
      minimumPrice: null,
      canOverrideDiscount: false,
    });
    expect(priced.unitPrice.toNumber()).toBe(100);
    expect(priced.limited).toBe(true);
  });

  it('uses a manually typed price for that sale', () => {
    const priced = quoteSaleUnitPrice({
      catalogUnitPrice: 100,
      requestedUnitPrice: 80,
      maxDiscountPercent: 0,
      minimumPrice: null,
      canOverrideDiscount: true,
    });
    expect(priced.unitPrice.toNumber()).toBe(80);
  });
});
