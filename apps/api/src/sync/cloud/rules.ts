export const SYNC_PAGE = 100;

const ZERO_DEVICE = '00000000-0000-0000-0000-000000000000';

export function salesNumber(deviceId: string, last: number): string {
  const prefix = deviceId.startsWith(ZERO_DEVICE) ? '' : `${deviceId.slice(0, 4).toUpperCase()}-`;
  return `PV-${prefix}${String(last).padStart(6, '0')}`;
}

export function fiscalNumber(deviceId: string, last: number): number {
  if (deviceId.startsWith(ZERO_DEVICE)) return last;
  const slot = (Number.parseInt(deviceId.slice(0, 3), 16) % 800) + 100;
  return last + slot * 1_000_000;
}

export function shouldCatchUp(rowCount: number, pageSize = SYNC_PAGE): boolean {
  return rowCount >= pageSize;
}

export async function catchUp(pull: () => Promise<number>, pageSize = SYNC_PAGE): Promise<number> {
  let rounds = 0;
  let count = 0;
  do {
    count = await pull();
    rounds += 1;
    if (rounds >= 500) break;
  } while (shouldCatchUp(count, pageSize));
  return rounds;
}

export function backupName(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `kommex_${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}_${pad(date.getHours())}-${pad(date.getMinutes())}-${pad(date.getSeconds())}.backup`;
}

export function filesToDelete(names: string[], keep: number): string[] {
  const sorted = names.filter((name) => /^kommex_\d{4}-\d{2}-\d{2}_\d{2}-\d{2}(-\d{2})?\.backup$/.test(name)).sort();
  const retain = Math.max(keep, 1);
  if (sorted.length <= retain) return [];
  return sorted.slice(0, sorted.length - retain);
}

export function schemaRelation(local: string, incoming: string): 'same' | 'older' | 'newer' {
  if (incoming > local) return 'newer';
  if (incoming < local) return 'older';
  return 'same';
}

export function lastDueAt(dailyAt: string, now: Date): Date | null {
  const matched = /^(\d{2}):(\d{2})$/.exec(dailyAt);
  if (!matched) return null;
  const due = new Date(now);
  due.setHours(Number(matched[1]), Number(matched[2]), 0, 0);
  if (due.getTime() > now.getTime()) due.setDate(due.getDate() - 1);
  return due;
}
