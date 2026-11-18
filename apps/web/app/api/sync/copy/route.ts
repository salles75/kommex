import { backendUnavailable, backendUrl, passthrough } from '@/lib/server/backend';

export async function POST(request: Request): Promise<Response> {
  try {
    const body = await request.text();
    const login = await fetch(backendUrl('/api/v1/auth/login'), {
      method: 'POST',
      cache: 'no-store',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body,
    });
    if (!login.ok) return passthrough(login);
    const session = (await login.json()) as { accessToken?: string };
    if (!session.accessToken) {
      return Response.json({ message: 'A autenticação não retornou uma sessão válida.' }, { status: 502 });
    }
    const snapshot = await fetch(backendUrl('/api/v1/sync/snapshot'), {
      cache: 'no-store',
      headers: { Accept: 'application/json', Authorization: `Bearer ${session.accessToken}` },
    });
    if (!snapshot.ok) return passthrough(snapshot);
    return Response.json({ accessToken: session.accessToken, snapshot: await snapshot.json() });
  } catch (error) {
    return backendUnavailable(error);
  }
}
