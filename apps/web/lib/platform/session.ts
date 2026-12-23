import 'server-only';

import { createHmac, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';

import './db';

const COOKIE = 'kommex_platform';
const WEEK = 7 * 24 * 60 * 60 * 1000;

function secret(): string {
  const value = process.env.PLATFORM_SESSION_SECRET?.trim() ?? '';
  if (value.length < 64) throw new Error('PLATFORM_SESSION_SECRET');
  return value;
}

export function sessionConfigured(): boolean {
  return (
    (process.env.PLATFORM_SESSION_SECRET?.trim().length ?? 0) >= 64 &&
    Boolean((process.env.PLATFORM_DATABASE_URL || process.env.SYNC_DATABASE_URL)?.trim()) &&
    Boolean(process.env.PLATFORM_OWNER_EMAIL?.trim()) &&
    (process.env.PLATFORM_OWNER_PASSWORD?.length ?? 0) >= 8
  );
}

export function signSession(operatorId: string): string {
  const payload = Buffer.from(JSON.stringify({ sub: operatorId, exp: Date.now() + WEEK }), 'utf8').toString('base64url');
  const mac = createHmac('sha256', secret()).update(payload).digest('base64url');
  return `${payload}.${mac}`;
}

export async function readOperatorId(): Promise<string | null> {
  if (!sessionConfigured()) return null;
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const [payload, mac] = token.split('.');
  if (!payload || !mac) return null;
  const expected = createHmac('sha256', secret()).update(payload).digest('base64url');
  const left = Buffer.from(mac);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !timingSafeEqual(left, right)) return null;
  try {
    const body = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { sub?: string; exp?: number };
    if (!body.sub || typeof body.exp !== 'number' || body.exp < Date.now()) return null;
    return body.sub;
  } catch {
    return null;
  }
}

export async function writeSession(operatorId: string): Promise<void> {
  (await cookies()).set(COOKIE, signSession(operatorId), {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/admin',
    maxAge: WEEK / 1000,
  });
}

export async function clearSession(): Promise<void> {
  (await cookies()).set(COOKIE, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/admin',
    maxAge: 0,
  });
}

export { COOKIE };
