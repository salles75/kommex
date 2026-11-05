import { putVendaPendente, removeVendaPendente } from '@/lib/pdv-catalog';

const DB_NAME = 'kommex-pdv';

export interface HeldSale {
  id: string;
  at: string;
  label: string;
  cart: unknown[];
  customerId: string;
  warehouseId: string;
  orderDiscount: string;
}

export interface QueuedSale {
  id: string;
  idempotencyKey: string;
  body: Record<string, unknown>;
  createdAt: string;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 2);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('snapshot')) db.createObjectStore('snapshot');
      if (!db.objectStoreNames.contains('held')) db.createObjectStore('held', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('outbox')) db.createObjectStore('outbox', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('records')) db.createObjectStore('records');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function withStore<T>(
  name: 'snapshot' | 'held' | 'outbox' | 'records',
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(name, mode);
    const request = run(transaction.objectStore(name));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function savePdvSnapshot(value: unknown): Promise<void> {
  await withStore('snapshot', 'readwrite', (store) => store.put(value, 'latest'));
}

export async function readPdvSnapshot<T>(): Promise<T | null> {
  const value = await withStore<T | undefined>('snapshot', 'readonly', (store) => store.get('latest'));
  return value ?? null;
}

export async function listHeldSales(): Promise<HeldSale[]> {
  const rows = await withStore<HeldSale[]>('held', 'readonly', (store) => store.getAll());
  return rows.sort((left, right) => right.at.localeCompare(left.at));
}

export async function parkSale(sale: HeldSale): Promise<void> {
  await withStore('held', 'readwrite', (store) => store.put(sale));
}

export async function takeHeldSale(id: string): Promise<HeldSale | null> {
  const sale = await withStore<HeldSale | undefined>('held', 'readwrite', (store) => store.get(id));
  if (!sale) return null;
  await withStore('held', 'readwrite', (store) => store.delete(id));
  return sale;
}

export async function listQueuedSales(): Promise<QueuedSale[]> {
  const rows = await withStore<QueuedSale[]>('outbox', 'readonly', (store) => store.getAll());
  return rows.sort((left, right) => left.createdAt.localeCompare(right.createdAt));
}

export async function enqueueSale(sale: QueuedSale): Promise<void> {
  await withStore('outbox', 'readwrite', (store) => store.put(sale));
  await putVendaPendente(sale).catch(() => undefined);
}

export async function dropQueuedSale(id: string): Promise<void> {
  await withStore('outbox', 'readwrite', (store) => store.delete(id));
  await removeVendaPendente(id).catch(() => undefined);
}

const PRICE_TTL_MS = 10 * 60 * 1000;
const priceMemory = new Map<string, { at: number; value: unknown }>();

export async function saveRecord(key: string, value: unknown): Promise<void> {
  await withStore('records', 'readwrite', (store) => store.put(value, key));
}

export async function readRecord<T>(key: string): Promise<T | null> {
  const value = await withStore<T | undefined>('records', 'readonly', (store) => store.get(key));
  return value ?? null;
}

export function freshPrice<T>(key: string): T | null {
  const hit = priceMemory.get(key);
  if (!hit || Date.now() - hit.at > PRICE_TTL_MS) return null;
  return hit.value as T;
}

export function rememberPrice(key: string, value: unknown): void {
  priceMemory.set(key, { at: Date.now(), value });
  void saveRecord(`price:${key}`, { at: Date.now(), value }).catch(() => undefined);
}

export async function storedPrice<T>(key: string): Promise<T | null> {
  const hit = priceMemory.get(key);
  if (hit) return hit.value as T;
  const saved = await readRecord<{ at: number; value: T }>(`price:${key}`).catch(() => null);
  if (!saved) return null;
  priceMemory.set(key, saved);
  return saved.value;
}
