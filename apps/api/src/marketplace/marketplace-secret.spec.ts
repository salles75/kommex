import { createCipheriv, createHash, randomBytes } from 'node:crypto';

import { openSecret, sealSecret } from './marketplace-secret';

describe('marketplace secret', () => {
  const previousJwt = process.env.APP_JWT_SECRET;
  const previousSecrets = process.env.APP_SECRETS_KEY;

  beforeAll(() => {
    process.env.APP_JWT_SECRET = 'a'.repeat(64);
    process.env.APP_SECRETS_KEY = 'b'.repeat(64);
  });

  afterAll(() => {
    process.env.APP_JWT_SECRET = previousJwt;
    process.env.APP_SECRETS_KEY = previousSecrets;
  });

  it('seals new secrets with the data key, not the JWT secret', () => {
    const sealed = sealSecret('partner-key-123');
    expect(sealed.startsWith('v2:')).toBe(true);
    expect(sealed).not.toContain('partner-key-123');
    expect(openSecret(sealed)).toBe('partner-key-123');
  });

  it('still opens secrets sealed with the previous JWT-derived key', () => {
    const key = createHash('sha256').update('a'.repeat(64)).digest();
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update('legacy-token', 'utf8'), cipher.final()]);
    const sealed = ['v1', iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), encrypted.toString('base64url')].join(':');
    expect(openSecret(sealed)).toBe('legacy-token');
  });
});
