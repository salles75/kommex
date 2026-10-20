import { productCannotBeDeleted, isForeignKeyViolation } from './delete-product';

describe('product deletion', () => {
  it('keeps a product that already has history or stock', () => {
    expect(productCannotBeDeleted({ history: true, stockHeld: false })).toBe(true);
    expect(productCannotBeDeleted({ history: false, stockHeld: true })).toBe(true);
    expect(productCannotBeDeleted({ history: false, stockHeld: false })).toBe(false);
  });

  it('recognizes a foreign-key refusal from Postgres', () => {
    expect(isForeignKeyViolation({ code: '23503' })).toBe(true);
    expect(isForeignKeyViolation({ cause: { code: '23503' } })).toBe(true);
    expect(isForeignKeyViolation({ code: '23505' })).toBe(false);
    expect(isForeignKeyViolation(null)).toBe(false);
  });
});
