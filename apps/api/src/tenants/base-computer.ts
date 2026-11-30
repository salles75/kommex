import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir, hostname } from 'node:os';
import { dirname, join } from 'node:path';

import { environment } from '../config/environment';

const MACHINE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function machineFilePath(): string {
  const syncFile = environment().KOMMEX_SYNC_FILE;
  if (syncFile) return join(dirname(syncFile), 'machine.json');
  return join(homedir(), '.kommex', 'machine.json');
}

let pending: Promise<{ machineId: string; suggestedName: string }> | null = null;

export function thisMachine(): Promise<{ machineId: string; suggestedName: string }> {
  pending ??= readOrCreate().finally(() => {
    pending = null;
  });
  return pending;
}

async function readOrCreate(): Promise<{ machineId: string; suggestedName: string }> {
  const path = machineFilePath();
  try {
    const parsed = JSON.parse(await readFile(path, 'utf8')) as { machineId?: unknown };
    if (typeof parsed.machineId === 'string' && MACHINE_ID.test(parsed.machineId)) {
      return { machineId: parsed.machineId.toLowerCase(), suggestedName: suggestedName() };
    }
  } catch {
    // The file is created below when this computer has no identity yet.
  }
  const machineId = randomUUID();
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, JSON.stringify({ machineId }), { encoding: 'utf8', mode: 0o600 });
  return { machineId, suggestedName: suggestedName() };
}

function suggestedName(): string {
  const named = environment().KOMMEX_LAN_NAME?.trim();
  return (named || hostname()).slice(0, 40);
}
