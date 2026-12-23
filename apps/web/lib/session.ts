'use client';

import { httpError, normalizeSession } from '@/lib/api';
import type { SessionUserView } from '@/lib/types';

let cached: SessionUserView | null | undefined;
let pending: Promise<SessionUserView | null> | null = null;

export function peekSession(): SessionUserView | null {
  return cached ?? null;
}

export function rememberSession(session: SessionUserView): void {
  cached = session;
}

export function clearSessionCache(): void {
  cached = undefined;
  pending = null;
}

let leaving = false;

export function abandonSession(nextPath: string): void {
  if (leaving || typeof window === 'undefined') return;
  leaving = true;
  clearSessionCache();
  const next = nextPath.startsWith('/') && !nextPath.startsWith('//') ? nextPath : '/dashboard';
  void fetch('/api/auth/logout', { method: 'POST' })
    .catch(() => undefined)
    .then(() => {
      window.location.replace(`/entrar?next=${encodeURIComponent(next)}`);
    });
}

export function loadSession(options?: { fresh?: boolean }): Promise<SessionUserView | null> {
  if (!options?.fresh) {
    if (cached !== undefined) return Promise.resolve(cached);
    if (pending) return pending;
  } else {
    cached = undefined;
  }

  const request = fetch('/api/auth/session', {
    cache: 'no-store',
    signal: AbortSignal.timeout(30_000),
  })
    .then(async (response) => {
      if (response.status === 401) return null;
      const payload = (await response.json()) as unknown;
      if (!response.ok) throw httpError(payload, response.status);
      cached = normalizeSession(payload);
      return cached;
    })
    .finally(() => {
      if (pending === request) pending = null;
    });

  pending = request;
  return request;
}
