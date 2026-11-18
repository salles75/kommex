import { backendUnavailable, backendUrl, passthrough } from '@/lib/server/backend';

export async function GET(request: Request): Promise<Response> {
  const authorization = request.headers.get('authorization');
  if (!authorization?.startsWith('Bearer ')) {
    return Response.json({ message: 'Sessão não encontrada.' }, { status: 401 });
  }
  try {
    const upstream = await fetch(backendUrl('/api/v1/sync/snapshot'), {
      cache: 'no-store',
      headers: { Accept: 'application/json', Authorization: authorization },
    });
    return passthrough(upstream);
  } catch (error) {
    return backendUnavailable(error);
  }
}
