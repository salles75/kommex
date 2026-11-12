import { releaseManifestSchema, type ReleaseManifest } from '@kommex/contracts';

const versionPattern = /^\d+(?:\.\d+){1,3}$/;

export function compareVersions(left: string, right: string): number | null {
  const a = versionParts(left);
  const b = versionParts(right);
  if (!a || !b) return null;
  const length = Math.max(a.length, b.length);
  for (let index = 0; index < length; index += 1) {
    const av = a[index] ?? 0;
    const bv = b[index] ?? 0;
    if (av !== bv) return av > bv ? 1 : -1;
  }
  return 0;
}

export function versionIsNewer(available: string, current: string): boolean {
  const order = compareVersions(available, current);
  return order != null && order > 0;
}

export function parseReleaseManifest(payload: unknown): ReleaseManifest {
  return releaseManifestSchema.parse(payload);
}

function versionParts(value: string): number[] | null {
  if (!versionPattern.test(value)) return null;
  return value.split('.').map((part) => Number(part));
}
