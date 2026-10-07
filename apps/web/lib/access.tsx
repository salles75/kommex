'use client';

import { createContext, useContext } from 'react';

import { canSession } from '@/lib/api';
import type { SessionUserView } from '@/lib/types';

const AccessContext = createContext<{ user: SessionUserView | null; ready: boolean }>({
  user: null,
  ready: false,
});

export function SessionAccessProvider({
  user,
  ready,
  children,
}: {
  user: SessionUserView | null;
  ready: boolean;
  children: React.ReactNode;
}): React.ReactNode {
  return <AccessContext.Provider value={{ user, ready }}>{children}</AccessContext.Provider>;
}

export function useAccess(): { user: SessionUserView | null; ready: boolean } {
  return useContext(AccessContext);
}

export function usePermission(permission: string): { ready: boolean; allowed: boolean } {
  const access = useAccess();
  return {
    ready: access.ready,
    allowed: access.ready && canSession(access.user, permission),
  };
}

export function omitLockedFields<T extends object>(
  input: T,
  locked: boolean,
  fields: readonly (keyof T)[],
): T {
  if (!locked) return input;
  const next = { ...input };
  for (const field of fields) delete next[field];
  return next;
}
