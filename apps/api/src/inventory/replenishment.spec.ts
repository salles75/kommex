import {
  computeSuggestedMinimum,
  resolveEffectiveMinimum,
  resolveMinimumStockMode,
} from './replenishment';

describe('replenishment policy', () => {
  it('suggests zero without sales history', () => {
    expect(computeSuggestedMinimum({ quantitySold: 0 })).toBe(0);
  });

  it('covers fourteen days of demand with a safety factor', () => {
    expect(computeSuggestedMinimum({ quantitySold: 30, lookbackDays: 30 })).toBe(17);
  });

  it('honors a shorter coverage window', () => {
    expect(computeSuggestedMinimum({ quantitySold: 30, lookbackDays: 30, coverageDays: 7 })).toBe(
      9,
    );
  });

  it('treats an informed minimum as a manual override', () => {
    expect(resolveMinimumStockMode({ minimumStock: 4 })).toBe('MANUAL');
    expect(resolveMinimumStockMode({})).toBe('AUTOMATIC');
    expect(
      resolveMinimumStockMode({
        minimumStockMode: 'AUTOMATIC',
        minimumStock: 4,
        existingMode: 'MANUAL',
      }),
    ).toBe('AUTOMATIC');
  });

  it('does not alert services or items without sales history', () => {
    expect(
      resolveEffectiveMinimum({
        trackStock: true,
        kind: 'SERVICE',
        mode: 'AUTOMATIC',
        manualMinimum: null,
        suggestedMinimum: 10,
      }).source,
    ).toBe('NONE');
    expect(
      resolveEffectiveMinimum({
        trackStock: true,
        kind: 'PRODUCT',
        mode: 'AUTOMATIC',
        manualMinimum: 2,
        suggestedMinimum: 0,
      }),
    ).toEqual({ effective: null, source: 'AUTOMATIC' });
    expect(
      resolveEffectiveMinimum({
        trackStock: true,
        kind: 'PRODUCT',
        mode: 'MANUAL',
        manualMinimum: 2,
        suggestedMinimum: 17,
      }),
    ).toEqual({ effective: 2, source: 'MANUAL' });
  });
});
