import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';

import { AUTH_COOKIE_NAME } from '@/lib/auth';
import { sessionCookieSecure } from '@/lib/server/session-cookie';

export async function POST(): Promise<Response> {
  (await cookies()).set(AUTH_COOKIE_NAME, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: sessionCookieSecure(),
    path: '/',
    maxAge: 0,
  });

  return NextResponse.json({ success: true });
}
