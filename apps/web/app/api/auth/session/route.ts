import { authenticatedBackendRequest, backendUnavailable, passthrough } from '@/lib/server/backend';
import { clearSessionCookie } from '@/lib/server/session-cookie';

export async function GET(): Promise<Response> {
  try {
    const upstream = await authenticatedBackendRequest('/api/v1/me');
    if (upstream.status === 401) await clearSessionCookie();
    return passthrough(upstream);
  } catch (error) {
    return backendUnavailable(error);
  }
}
