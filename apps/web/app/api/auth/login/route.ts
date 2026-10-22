import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';

import { AUTH_COOKIE_NAME } from '@/lib/auth';
import type { AuthResponse, LoginRequest } from '@/lib/contract-types';
import { backendUnavailable, backendUrl, passthrough } from '@/lib/server/backend';
import { sessionCookieSecure } from '@/lib/server/session-cookie';

export async function POST(request: Request): Promise<Response> {
  let input: LoginRequest;
  try {
    input = (await request.json()) as LoginRequest;
  } catch {
    return NextResponse.json({ message: 'Informe organização, e-mail e senha.' }, { status: 400 });
  }

  try {
    const upstream = await fetch(backendUrl('/api/v1/auth/login'), {
      method: 'POST',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(input),
    });

    if (!upstream.ok) return passthrough(upstream);

    const payload = (await upstream.json()) as AuthResponse;
    if (!payload.accessToken) {
      return NextResponse.json(
        { message: 'A autenticação não retornou uma sessão válida.' },
        { status: 502 },
      );
    }

    const maxAge =
      typeof payload.expiresInSeconds === 'number' && payload.expiresInSeconds > 0
        ? payload.expiresInSeconds
        : undefined;
    (await cookies()).set(AUTH_COOKIE_NAME, payload.accessToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: sessionCookieSecure(),
      path: '/',
      maxAge,
    });

    return NextResponse.json({
      expiresInSeconds: payload.expiresInSeconds,
      user: payload.user,
    });
  } catch (error) {
    return backendUnavailable(error);
  }
}
