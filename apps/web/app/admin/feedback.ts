import 'server-only';

import { redirect } from 'next/navigation';

import { PanelError } from '@/lib/platform/core';

function withParam(path: string, key: string, message: string): string {
  const separator = path.includes('?') ? '&' : '?';
  return `${path}${separator}${key}=${encodeURIComponent(message)}`;
}

export function fail(path: string, error: unknown): never {
  const message = error instanceof PanelError ? error.message : 'Não foi possível concluir.';
  redirect(withParam(path, 'erro', message));
}

export function done(path: string, message: string): never {
  redirect(withParam(path, 'ok', message));
}
