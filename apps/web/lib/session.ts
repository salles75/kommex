'use client';

import { normalizeSession, readApiMessage } from '@/lib/api';
import type { SessionUserView } from '@/lib/types';

let cached: SessionUserView | null | undefined;
let pending: Promise<SessionUserView | null> | null = null;

export function peekSession(): SessionUserView | null {
  return cached ?? null;
}

export function clearSessionCache(): void {
  cached = undefined;
  pending = null;
}

export function loadSession(): Promise<SessionUserView | null> {
  if (cached !== undefined) return Promise.resolve(cached);
  if (pending) return pending;

  const request = fetch('/api/auth/session', { cache: 'no-store' })
    .then(async (response) => {
      if (response.status === 401) return null;
      const payload = (await response.json()) as unknown;
      if (!response.ok) throw new Error(readApiMessage(payload));
      cached = normalizeSession(payload);
      return cached;
    })
    .finally(() => {
      if (pending === request) pending = null;
    });

  pending = request;
  return request;
}
