import { HttpStatus } from '@nestjs/common';
import { DomainError } from '../common/http';
import { decideSaleUnitPrice } from './sale-price';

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
});
