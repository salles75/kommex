import { NextResponse } from 'next/server';

import { clearSessionCookie } from '@/lib/server/session-cookie';

export async function POST(): Promise<Response> {
  await clearSessionCookie();
  return NextResponse.json({ success: true });
}

export async function GET(): Promise<Response> {
  await clearSessionCookie();
  return new NextResponse(null, {
    status: 307,
    headers: { Location: '/entrar' },
  });
}
