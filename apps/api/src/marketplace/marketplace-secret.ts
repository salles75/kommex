import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

function keyFrom(secret: string, name: string): Buffer {
  if (secret.length < 64) {
    throw new Error(`${name} ausente`);
  }
  return createHash('sha256').update(secret).digest();
}

function secretsKey(): Buffer {
  return keyFrom(process.env.APP_SECRETS_KEY ?? '', 'APP_SECRETS_KEY');
}

function legacyJwtKey(): Buffer {
  return keyFrom(process.env.APP_JWT_SECRET ?? '', 'APP_JWT_SECRET');
}

function seal(version: 'v2', key: Buffer, plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [version, iv.toString('base64url'), tag.toString('base64url'), encrypted.toString('base64url')].join(
    ':',
  );
}

function open(key: Buffer, iv: string, tag: string, data: string): string {
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([
    decipher.update(Buffer.from(data, 'base64url')),
    decipher.final(),
  ]).toString('utf8');
}

export function sealSecret(plain: string): string {
  return seal('v2', secretsKey(), plain);
}

export function openSecret(sealed: string): string {
  const [version, iv, tag, data] = sealed.split(':');
  if (!iv || !tag || !data) {
    throw new Error('Segredo do marketplace ilegível');
  }
  if (version === 'v2') return open(secretsKey(), iv, tag, data);
  if (version === 'v1') return open(legacyJwtKey(), iv, tag, data);
  throw new Error('Segredo do marketplace ilegível');
}
