import { HttpException, HttpStatus } from '@nestjs/common';

const WINDOW_MS = 15 * 60 * 1000;
const LIMIT = 8;

type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();

function keyOf(email: string): string {
  return email.trim().toLowerCase();
}

export function assertLoginAllowed(email: string, now = Date.now()): void {
  const bucket = buckets.get(keyOf(email));
  if (!bucket || bucket.resetAt <= now || bucket.count < LIMIT) return;
  throw new HttpException(
    'Muitas tentativas de entrada. Espere 15 minutos e tente de novo.',
    HttpStatus.TOO_MANY_REQUESTS,
  );
}

export function recordLoginFailure(email: string, now = Date.now()): void {
  const key = keyOf(email);
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + WINDOW_MS });
    return;
  }
  bucket.count += 1;
}

export function recordLoginSuccess(email: string): void {
  buckets.delete(keyOf(email));
}

export function resetLoginThrottle(): void {
  buckets.clear();
}
