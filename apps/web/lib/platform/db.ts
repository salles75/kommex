import 'server-only';

import { existsSync } from 'node:fs';
import path from 'node:path';
import { loadEnvFile } from 'node:process';
import { Pool } from 'pg';

for (const file of [
  path.resolve(process.cwd(), '../../.env'),
  path.resolve(process.cwd(), '.env'),
  path.resolve(process.cwd(), '../../env'),
  path.resolve(process.cwd(), 'env'),
]) {
  if (!existsSync(file)) continue;
  try {
    loadEnvFile(file);
  } catch {
    // A variable already present in the process stays as it is.
  }
}

const globalPool = globalThis as unknown as { kommexAdminPool?: Pool };

function poolOptions(url: string): ConstructorParameters<typeof Pool>[0] {
  const host = new URL(url).hostname;
  const supabase = host.endsWith('.supabase.co') || host.endsWith('.pooler.supabase.com');
  return supabase
    ? { connectionString: url, max: 4, ssl: { rejectUnauthorized: false } }
    : { connectionString: url, max: 4 };
}

export function database(): Pool {
  const url = (process.env.PLATFORM_DATABASE_URL || process.env.SYNC_DATABASE_URL)?.trim();
  if (!url) {
    throw new Error('PLATFORM_DATABASE_URL');
  }
  globalPool.kommexAdminPool ??= new Pool(poolOptions(url));
  return globalPool.kommexAdminPool;
}

export function isMissingRelation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && (error as { code?: string }).code === '42P01';
}

export function isAuthFailure(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && (error as { code?: string }).code === '28P01';
}

export function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && (error as { code?: string }).code === '23505';
}

export function isPoolBusy(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const code = 'code' in error ? String((error as { code?: string }).code ?? '') : '';
  const message = error instanceof Error ? error.message : '';
  return code === 'XX000' || code === '53300' || message.includes('EMAXCONNSESSION') || message.includes('max clients');
}
