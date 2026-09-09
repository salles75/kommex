import 'server-only';

import { cookies } from 'next/headers';

import { AUTH_COOKIE_NAME } from '@/lib/auth';

export function backendUrl(path: string): string {
  const origin = process.env.BACKEND_URL?.replace(/\/+$/, '');
  if (!origin) {
    throw new Error('BACKEND_URL não está configurada no servidor web.');
  }
  return `${origin}${path.startsWith('/') ? path : `/${path}`}`;
}

export async function authenticatedBackendRequest(
  path: string,
  init?: RequestInit,
): Promise<Response> {
  const token = (await cookies()).get(AUTH_COOKIE_NAME)?.value;
  if (!token) {
    return Response.json({ message: 'Sessão não encontrada.' }, { status: 401 });
  }

  return fetch(backendUrl(path), {
    ...init,
    cache: 'no-store',
    headers: {
      Accept: 'application/json',
      ...init?.headers,
      Authorization: `Bearer ${token}`,
    },
  });
}

export function backendUnavailable(error: unknown): Response {
  console.error('Backend request failed', error);
  return Response.json({ message: 'O serviço está indisponível no momento.' }, { status: 502 });
}

export async function passthrough(upstream: Response): Promise<Response> {
  const headers = new Headers();
  const contentType = upstream.headers.get('content-type');
  const disposition = upstream.headers.get('content-disposition');
  if (contentType) headers.set('content-type', contentType);
  if (disposition) headers.set('content-disposition', disposition);
  const requestId = upstream.headers.get('x-request-id');
  if (requestId) headers.set('x-request-id', requestId);

  return new Response(await upstream.arrayBuffer(), {
    status: upstream.status,
    headers,
  });
}
