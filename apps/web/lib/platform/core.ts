import 'server-only';

import { database, isAuthFailure, isMissingRelation, isPoolBusy } from './db';

export class PanelError extends Error {
  constructor(message: string) {
    super(message);
  }
}

export function readText(form: FormData, key: string): string {
  const value = form.get(key);
  return typeof value === 'string' ? value.trim() : '';
}

export async function query<T extends Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  try {
    const result = await database().query<T>(sql, params);
    return result.rows;
  } catch (error) {
    if (isMissingRelation(error)) {
      throw new PanelError(
        'A nuvem ainda não tem a tabela deste painel. Suba a API uma vez com SYNC_DATABASE_URL para aplicar as migrations.',
      );
    }
    if (isAuthFailure(error)) {
      throw new PanelError('A nuvem recusou a senha configurada em PLATFORM_DATABASE_URL.');
    }
    if (isPoolBusy(error)) {
      throw new PanelError('A nuvem está com muitas conexões agora. Espere alguns segundos e tente de novo.');
    }
    throw error;
  }
}

export function systemOwnerEmail(): string {
  return process.env.PLATFORM_OWNER_EMAIL?.trim().toLowerCase() ?? '';
}
