const FRESH_MS = 20_000;
const STALE_MS = 3 * 60_000;

type Entry = {
  data: unknown;
  at: number;
  tags: string[];
  tagGeneration: Record<string, number>;
};

type GetEntry = {
  data: unknown;
  at: number;
  tag: string;
  generation: number;
};

const RELATED_TAGS: Record<string, readonly string[]> = {
  sales: ['inventory', 'finance', 'dashboard', 'fiscal', 'cash', 'wms', 'marketplace'],
  purchases: ['inventory', 'finance', 'dashboard', 'marketplace'],
  inventory: ['dashboard', 'marketplace'],
  customers: ['dashboard'],
  products: ['dashboard', 'marketplace'],
  suppliers: ['dashboard'],
  finance: ['dashboard', 'cash'],
  cash: ['dashboard'],
  fiscal: ['sales'],
  wms: ['sales', 'inventory', 'marketplace'],
  branches: ['organization'],
  'product-packages': ['products'],
};

const listeners = new Set<() => void>();

function publish(): void {
  for (const listener of listeners) listener();
}

export function subscribeResource(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function resourceIsFresh(entry: { at: number } | null): boolean {
  return entry != null && Date.now() - entry.at <= FRESH_MS;
}

export function readResourceSnapshot(key: string): Entry | null {
  const entry = entries.get(key);
  if (!entry || !current(entry) || Date.now() - entry.at > STALE_MS) return null;
  return entry;
}

const entries = new Map<string, Entry>();
const inflight = new Map<string, Promise<unknown>>();
const tokens = new Map<string, number>();
const generations = new Map<string, number>();
const gets = new Map<string, GetEntry>();
const getFlights = new Map<string, Promise<unknown>>();

export type ResourceCacheRef = {
  key: string;
  tags?: readonly string[];
};

export function tagsFromKey(key: string): string[] {
  const tags = new Set<string>();
  for (const part of key.split('+')) {
    const body = part.startsWith('screen:') ? part.slice('screen:'.length) : part;
    const head = body.split(/[/?]/)[0];
    if (head) tags.add(head);
  }
  return [...tags];
}

export function tagOfPath(path: string): string {
  return path.replace(/^\/+/, '').split(/[/?]/)[0] ?? '';
}

function generationOf(tag: string): number {
  return generations.get(tag) ?? 0;
}

function snapshot(tags: readonly string[]): Record<string, number> {
  return Object.fromEntries(tags.map((tag) => [tag, generationOf(tag)]));
}

function current(entry: Entry): boolean {
  return entry.tags.every((tag) => generationOf(tag) === (entry.tagGeneration[tag] ?? -1));
}

export function peekResource<T>(key: string): { data: T; fresh: boolean } | null {
  const entry = entries.get(key);
  if (!entry) return null;
  if (!current(entry) || Date.now() - entry.at > STALE_MS) {
    entries.delete(key);
    return null;
  }
  return { data: entry.data as T, fresh: Date.now() - entry.at <= FRESH_MS };
}

export function loadResource<T>(
  key: string,
  loader: () => Promise<T>,
  options?: { force?: boolean; tags?: readonly string[] },
): Promise<T> {
  const tags = options?.tags?.length ? [...options.tags] : tagsFromKey(key);
  if (!options?.force) {
    const peeked = peekResource<T>(key);
    if (peeked?.fresh) return Promise.resolve(peeked.data);
    const pending = inflight.get(key);
    if (pending) return pending as Promise<T>;
  }

  const token = (tokens.get(key) ?? 0) + 1;
  tokens.set(key, token);
  const tagGeneration = snapshot(tags);
  const request = loader()
    .then((data) => {
      if (tokens.get(key) !== token) return data;
      if (tags.some((tag) => generationOf(tag) !== tagGeneration[tag])) return data;
      entries.set(key, { data, at: Date.now(), tags, tagGeneration });
      publish();
      return data;
    })
    .finally(() => {
      if (inflight.get(key) === request) inflight.delete(key);
    });
  inflight.set(key, request);
  return request;
}

export function prefetchResource<T>(
  key: string,
  loader: () => Promise<T>,
  tags?: readonly string[],
): Promise<void> {
  return loadResource(key, loader, { tags }).then(
    () => undefined,
    () => undefined,
  );
}

export function invalidateResourceTag(tag: string): void {
  const tags = new Set<string>([tag, ...(RELATED_TAGS[tag] ?? [])]);
  for (const item of tags) generations.set(item, generationOf(item) + 1);
  for (const [key, entry] of entries) {
    if (entry.tags.some((item) => tags.has(item))) entries.delete(key);
  }
  for (const [path, entry] of gets) {
    if (tags.has(entry.tag)) gets.delete(path);
  }
  publish();
}

export function resetResourceCache(): void {
  entries.clear();
  inflight.clear();
  tokens.clear();
  generations.clear();
  gets.clear();
  getFlights.clear();
  publish();
}

export function readFreshGet<T>(path: string): T | undefined {
  const hit = gets.get(path);
  if (!hit) return undefined;
  if (generationOf(hit.tag) !== hit.generation || Date.now() - hit.at > FRESH_MS) {
    gets.delete(path);
    return undefined;
  }
  return hit.data as T;
}

export function rememberGet(path: string, data: unknown, generation: number): void {
  const tag = tagOfPath(path);
  if (data === undefined || generationOf(tag) !== generation) return;
  gets.set(path, { data, at: Date.now(), tag, generation });
}

export function generationForPath(path: string): number {
  return generationOf(tagOfPath(path));
}

export function readGetFlight(path: string): Promise<unknown> | undefined {
  return getFlights.get(path);
}

export function retainGetFlight(path: string, request: Promise<unknown>): void {
  getFlights.set(path, request);
}

export function releaseGetFlight(path: string, request: Promise<unknown>): void {
  if (getFlights.get(path) === request) getFlights.delete(path);
}
