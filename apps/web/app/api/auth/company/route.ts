import { backendUnavailable, backendUrl, passthrough } from '@/lib/server/backend';

export async function GET(): Promise<Response> {
  try {
    const upstream = await fetch(backendUrl('/api/v1/auth/company'), {
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    return passthrough(upstream);
  } catch (error) {
    return backendUnavailable(error);
  }
}
