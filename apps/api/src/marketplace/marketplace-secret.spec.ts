import { openSecret, sealSecret } from './marketplace-secret';

describe('marketplace secret', () => {
  const previous = process.env.APP_JWT_SECRET;

  beforeAll(() => {
    process.env.APP_JWT_SECRET = 'a'.repeat(64);
  });

  afterAll(() => {
    process.env.APP_JWT_SECRET = previous;
  });

  it('round-trips the application secret without storing it in clear text', () => {
    const sealed = sealSecret('partner-key-123');
    expect(sealed.startsWith('v1:')).toBe(true);
    expect(sealed).not.toContain('partner-key-123');
    expect(openSecret(sealed)).toBe('partner-key-123');
  });
});