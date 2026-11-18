import type { NextRequest } from 'next/server';

import { backendUnavailable, backendUrl, passthrough } from '@/lib/server/backend';

interface RouteContext {
  params: Promise<{ path: string[] }>;
}

async function forward(request: NextRequest, context: RouteContext): Promise<Response> {
  const authorization = request.headers.get('authorization');
  if (!authorization?.startsWith('Bearer ')) {
    return Response.json({ message: 'Sessão não encontrada.' }, { status: 401 });
  }
  const { path } = await context.params;
  if (!path.length || path.some((segment) => segment === '.' || segment === '..')) {
    return Response.json({ message: 'Caminho inválido.' }, { status: 400 });
  }
  try {
    const upstream = await fetch(backendUrl(`/api/v1/${path.map(encodeURIComponent).join('/')}${request.nextUrl.search}`), {
      method: request.method,
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        Authorization: authorization,
        'Content-Type': request.headers.get('content-type') ?? 'application/json',
      },
      body: request.method === 'GET' || request.method === 'HEAD' ? undefined : await request.text(),
    });
    return passthrough(upstream);
  } catch (error) {
    return backendUnavailable(error);
  }
}

export const POST = forward;
export const PUT = forward;
export const PATCH = forward;
export const DELETE = forward;
