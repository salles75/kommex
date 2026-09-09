import { authenticatedBackendRequest, backendUnavailable, passthrough } from '@/lib/server/backend';

export async function GET(): Promise<Response> {
  try {
    const upstream = await authenticatedBackendRequest('/api/v1/me');
    return passthrough(upstream);
  } catch (error) {
    return backendUnavailable(error);
  }
}
