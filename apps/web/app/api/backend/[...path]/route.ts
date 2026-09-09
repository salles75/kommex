import type { NextRequest } from 'next/server';

import { authenticatedBackendRequest, backendUnavailable, passthrough } from '@/lib/server/backend';

interface RouteContext {
  params: Promise<{ path: string[] }>;
}

async function proxy(request: NextRequest, context: RouteContext): Promise<Response> {
  const { path } = await context.params;
  if (!path.length || path.some((segment) => segment === '.' || segment === '..')) {
    return Response.json({ message: 'Caminho de API inválido.' }, { status: 400 });
  }

  const safePath = path.map(encodeURIComponent).join('/');
  const upstreamPath = `/api/v1/${safePath}${request.nextUrl.search}`;

  try {
    const body =
      request.method === 'GET' || request.method === 'HEAD'
        ? undefined
        : await request.arrayBuffer();
    const contentType = request.headers.get('content-type');
    const upstream = await authenticatedBackendRequest(upstreamPath, {
      method: request.method,
      body,
      headers: contentType ? { 'Content-Type': contentType } : undefined,
    });
    return passthrough(upstream);
  } catch (error) {
    return backendUnavailable(error);
  }
}

export const GET = proxy;
export const POST = proxy;
export const PUT = proxy;
export const PATCH = proxy;
export const DELETE = proxy;
