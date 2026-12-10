import { backendUnavailable, backendUrl, passthrough } from '@/lib/server/backend';

const ALLOWED = new Set(['inbox', 'feed']);

interface RouteContext {
  params: Promise<{ op: string }>;
}

export async function POST(request: Request, context: RouteContext): Promise<Response> {
  const { op } = await context.params;
  if (!ALLOWED.has(op)) {
    return Response.json({ message: 'Não encontrado.' }, { status: 404 });
  }
  try {
    const body = await request.arrayBuffer();
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    };
    const stamp = request.headers.get('x-kommex-stamp');
    const sign = request.headers.get('x-kommex-sign');
    if (stamp) headers['X-Kommex-Stamp'] = stamp;
    if (sign) headers['X-Kommex-Sign'] = sign;
    const upstream = await fetch(backendUrl(`/api/v1/sync/${op}`), {
      method: 'POST',
      cache: 'no-store',
      headers,
      body,
    });
    return passthrough(upstream);
  } catch (error) {
    return backendUnavailable(error);
  }
}
