import 'server-only';

import { cookies } from 'next/headers';

import { AUTH_COOKIE_NAME } from '@/lib/auth';

export function sessionCookieSecure(): boolean {
  const flag = process.env['COOKIE_SECURE'];
  if (flag === 'true') return true;
  if (flag === 'false') return false;
  return process.env.NODE_ENV === 'production';
}

export async function clearSessionCookie(): Promise<void> {
  (await cookies()).set(AUTH_COOKIE_NAME, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: sessionCookieSecure(),
    path: '/',
    maxAge: 0,
  });
}
