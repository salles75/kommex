import { AppShell } from '@/components/layout/app-shell';
import { normalizeSession } from '@/lib/api';
import { authenticatedBackendRequest } from '@/lib/server/backend';
import type { SessionUserView } from '@/lib/types';

async function loadInitialSession(): Promise<SessionUserView | null> {
  try {
    const response = await authenticatedBackendRequest('/api/v1/me');
    if (!response.ok) return null;
    return normalizeSession(await response.json());
  } catch {
    return null;
  }
}

export default async function ProtectedLayout({
  children,
}: {
  children: React.ReactNode;
}): Promise<React.ReactNode> {
  const initialUser = await loadInitialSession();
  return <AppShell initialUser={initialUser}>{children}</AppShell>;
}
