import 'server-only';

import { redirect } from 'next/navigation';

import { assertSystemSession } from './panel';
import { clearSession, readOperatorId } from './session';

/** Só o proprietário do sistema, com sessão assinada e conta ativa, passa. */
export async function hasSystemSession(): Promise<boolean> {
  const operatorId = await readOperatorId();
  if (!operatorId) return false;
  return assertSystemSession(operatorId).catch(() => false);
}

export async function requireSystemSession(): Promise<void> {
  if (await hasSystemSession()) return;
  await clearSession();
  redirect('/admin/login');
}

/** Bloqueia requisição de outro site que tente usar o cookie do painel. */
export function sameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return request.headers.get('sec-fetch-site') === 'same-origin';
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host');
  try {
    return Boolean(host) && new URL(origin).host === host;
  } catch {
    return false;
  }
}
