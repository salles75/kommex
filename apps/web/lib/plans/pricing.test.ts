import { describe, expect, it } from 'vitest';

import {
  formatBRL,
  formatDiscount,
  parseMoney,
  periodsOf,
  priceBreakdown,
  readPlanForm,
  validatePlan,
  type PlanDraft,
} from './pricing';

function draft(overrides: Partial<PlanDraft> = {}): PlanDraft {
  return {
    tier: 'ouro',
    description: 'Para lojas que vendem online.',
    features: ['Fiscal'],
    monthly: { price: '100.00', discount: null },
    annual: { price: null, discount: null },
    featured: false,
    active: true,
    ...overrides,
  };
}

describe('parseMoney', () => {
  it('accepts Brazilian and dotted formats', () => {
    expect(parseMoney('49,90')).toBe('49.90');
    expect(parseMoney('49.9')).toBe('49.90');
    expect(parseMoney('1.234,56')).toBe('1234.56');
    expect(parseMoney('R$ 1.234,5')).toBe('1234.50');
    expect(parseMoney('0')).toBe('0.00');
  });

  it('rejects negative, malformed and oversized values', () => {
    expect(parseMoney('-1')).toBeNull();
    expect(parseMoney('abc')).toBeNull();
    expect(parseMoney('10,999')).toBeNull();
    expect(parseMoney('1.23.4')).toBeNull();
    expect(parseMoney('99999999999')).toBeNull();
    expect(parseMoney('')).toBeNull();
  });
});

describe('priceBreakdown', () => {
  it('returns the price unchanged without discount', () => {
    expect(priceBreakdown('99.90', null)).toEqual({
      original: '99.90',
      discount: '0.00',
      final: '99.90',
      hasDiscount: false,
    });
  });

  it('applies a percent discount rounding half up to cents', () => {
    expect(priceBreakdown('99.90', { kind: 'percent', value: '15.00' })).toEqual({
      original: '99.90',
      discount: '14.99',
      final: '84.91',
      hasDiscount: true,
    });
    expect(priceBreakdown('0.10', { kind: 'percent', value: '5.00' }).discount).toBe('0.01');
  });

  it('applies an amount discount exactly, without float drift', () => {
    expect(priceBreakdown('0.30', { kind: 'amount', value: '0.10' }).final).toBe('0.20');
    expect(priceBreakdown('1199.00', { kind: 'amount', value: '200.00' }).final).toBe('999.00');
  });

  it('never goes below zero', () => {
    expect(priceBreakdown('50.00', { kind: 'percent', value: '100.00' }).final).toBe('0.00');
    expect(priceBreakdown('50.00', { kind: 'amount', value: '80.00' }).final).toBe('0.00');
  });
});

describe('formatting', () => {
  it('formats reais with thousand separators', () => {
    expect(formatBRL('0')).toBe('R$ 0,00');
    expect(formatBRL('1234567.8')).toBe('R$ 1.234.567,80');
  });

  it('describes the discount', () => {
    expect(formatDiscount({ kind: 'percent', value: '12.50' })).toBe('12,5% off');
    expect(formatDiscount({ kind: 'amount', value: '20.00' })).toBe('R$ 20,00 off');
  });

  it('lists the periods that have a price', () => {
    expect(periodsOf(draft())).toEqual(['monthly']);
    expect(periodsOf(draft({ annual: { price: '900.00', discount: null } }))).toEqual(['monthly', 'annual']);
  });
});

describe('validatePlan', () => {
  it('accepts a valid plan', () => {
    expect(validatePlan(draft({ monthly: { price: '100.00', discount: { kind: 'percent', value: '10' } } }))).toEqual(
      {},
    );
  });

  it('rejects a discount larger than the price', () => {
    expect(
      validatePlan(draft({ monthly: { price: '100.00', discount: { kind: 'amount', value: '100.01' } } }))
        .monthlyDiscount,
    ).toMatch(/maior que o preço/);
    expect(
      validatePlan(draft({ monthly: { price: '100.00', discount: { kind: 'percent', value: '100.5' } } }))
        .monthlyDiscount,
    ).toMatch(/até 100/);
  });

  it('rejects negative and zero discounts and a discount without price', () => {
    expect(
      validatePlan(draft({ monthly: { price: '10.00', discount: { kind: 'amount', value: '-1' } } })).monthlyDiscount,
    ).toMatch(/negativo/);
    expect(
      validatePlan(draft({ monthly: { price: '10.00', discount: { kind: 'percent', value: '0' } } })).monthlyDiscount,
    ).toMatch(/maior que zero/);
    expect(
      validatePlan(draft({ annual: { price: null, discount: { kind: 'percent', value: '10' } } })).annualDiscount,
    ).toMatch(/preço anual/);
  });

  it('rejects a negative price', () => {
    expect(validatePlan(draft({ monthly: { price: '-1.00', discount: null } })).monthlyPrice).toMatch(/negativo/);
  });

  it('requires a price and a description to activate', () => {
    const errors = validatePlan(
      draft({ description: '', monthly: { price: null, discount: null }, annual: { price: null, discount: null } }),
    );
    expect(errors.active).toBeDefined();
    expect(errors.description).toBeDefined();
    expect(
      validatePlan(
        draft({ active: false, description: '', monthly: { price: null, discount: null } }),
      ),
    ).toEqual({});
  });
});

describe('readPlanForm', () => {
  function form(values: Record<string, string>, checks: string[] = []) {
    return readPlanForm(
      'prata',
      (key) => values[key] ?? '',
      (key) => checks.includes(key),
    );
  }

  it('reads prices, discounts and feature lines', () => {
    const { draft: plan, errors } = form(
      {
        description: ' Para começar ',
        features: 'PDV\n\n  Caixa  \n',
        monthlyPrice: '79,90',
        annualPrice: '799,00',
        annualDiscountKind: 'amount',
        annualDiscountValue: '100',
      },
      ['active', 'annualDiscountOn'],
    );
    expect(errors).toEqual({});
    expect(plan.description).toBe('Para começar');
    expect(plan.features).toEqual(['PDV', 'Caixa']);
    expect(plan.monthly).toEqual({ price: '79.90', discount: null });
    expect(plan.annual).toEqual({ price: '799.00', discount: { kind: 'amount', value: '100.00' } });
  });

  it('reports a malformed value instead of treating it as zero', () => {
    const { draft: plan, errors } = form({ monthlyPrice: '-10', description: 'x' }, ['active']);
    expect(plan.monthly.price).toBeNull();
    expect(errors.monthlyPrice).toBeDefined();
  });

  it('ignores the discount value when the discount is off', () => {
    const { draft: plan } = form({ monthlyPrice: '10', monthlyDiscountValue: '50' });
    expect(plan.monthly.discount).toBeNull();
  });
});
