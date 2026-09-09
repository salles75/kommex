import * as Crypto from "expo-crypto";
import * as SQLite from "expo-sqlite";

const DATABASE_NAME = "kommex-mobile.db";
const DATABASE_VERSION = 1;
const CACHE_VERSION = 1;

export type CacheCollection = "customers" | "products" | "inventory" | "sales";
export type PendingCommandStatus =
  | "pending"
  | "syncing"
  | "conflict"
  | "failed";

export type PendingCommand = {
  id: string;
  organization_id: string;
  route: string;
  method: "POST" | "PUT" | "PATCH" | "DELETE";
  payload: string;
  idempotency_key: string;
  status: PendingCommandStatus;
  attempts: number;
  created_at: string;
  last_error: string | null;
};

let databasePromise: Promise<SQLite.SQLiteDatabase> | null = null;

async function migrate(database: SQLite.SQLiteDatabase): Promise<void> {
  await database.execAsync("PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;");
  const row = await database.getFirstAsync<{ user_version: number }>(
    "PRAGMA user_version",
  );
  const currentVersion = row?.user_version ?? 0;

  if (currentVersion < DATABASE_VERSION) {
    await database.withTransactionAsync(async () => {
      await database.execAsync(`
        CREATE TABLE IF NOT EXISTS cache_entries (
          organization_id TEXT NOT NULL,
          collection TEXT NOT NULL,
          entity_id TEXT NOT NULL,
          payload TEXT NOT NULL,
          cache_version INTEGER NOT NULL,
          updated_at TEXT NOT NULL,
          PRIMARY KEY (organization_id, collection, entity_id)
        );

        CREATE INDEX IF NOT EXISTS cache_entries_lookup
          ON cache_entries (organization_id, collection, updated_at);

        CREATE TABLE IF NOT EXISTS pending_commands (
          id TEXT PRIMARY KEY NOT NULL,
          organization_id TEXT NOT NULL,
          route TEXT NOT NULL,
          method TEXT NOT NULL,
          payload TEXT NOT NULL,
          idempotency_key TEXT NOT NULL UNIQUE,
          status TEXT NOT NULL DEFAULT 'pending'
            CHECK (status IN ('pending', 'syncing', 'conflict', 'failed')),
          attempts INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          last_error TEXT
        );

        CREATE INDEX IF NOT EXISTS pending_commands_sync
          ON pending_commands (organization_id, status, created_at);

        PRAGMA user_version = 1;
      `);
    });
  }
}

export async function getDatabase(): Promise<SQLite.SQLiteDatabase> {
  databasePromise ??= SQLite.openDatabaseAsync(DATABASE_NAME).then(
    async (database) => {
      await migrate(database);
      await database.runAsync(
        "UPDATE pending_commands SET status = 'pending' WHERE status = 'syncing'",
      );
      return database;
    },
  );
  return databasePromise;
}

export async function initializeDatabase(): Promise<void> {
  await getDatabase();
}

export async function replaceCache<T extends { id: string }>(
  organizationId: string,
  collection: CacheCollection,
  entries: readonly T[],
): Promise<void> {
  const database = await getDatabase();
  const now = new Date().toISOString();
  await database.withTransactionAsync(async () => {
    await database.runAsync(
      "DELETE FROM cache_entries WHERE organization_id = ? AND collection = ?",
      organizationId,
      collection,
    );
    for (const entry of entries) {
      await database.runAsync(
        `INSERT INTO cache_entries
          (organization_id, collection, entity_id, payload, cache_version, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        organizationId,
        collection,
        entry.id,
        JSON.stringify(entry),
        CACHE_VERSION,
        now,
      );
    }
  });
}

export async function readCache<T>(
  organizationId: string,
  collection: CacheCollection,
): Promise<T[]> {
  const database = await getDatabase();
  const rows = await database.getAllAsync<{ payload: string }>(
    `SELECT payload FROM cache_entries
     WHERE organization_id = ? AND collection = ? AND cache_version = ?
     ORDER BY updated_at DESC`,
    organizationId,
    collection,
    CACHE_VERSION,
  );
  const values: T[] = [];
  for (const row of rows) {
    try {
      values.push(JSON.parse(row.payload) as T);
    } catch {
      // A malformed row is ignored; the next successful fetch replaces the cache.
    }
  }
  return values;
}

export async function enqueueCommand(input: {
  organizationId: string;
  route: string;
  method: PendingCommand["method"];
  payload: unknown;
  idempotencyKey?: string;
}): Promise<string> {
  const database = await getDatabase();
  const id = Crypto.randomUUID();
  const idempotencyKey = input.idempotencyKey ?? Crypto.randomUUID();
  await database.runAsync(
    `INSERT INTO pending_commands
      (id, organization_id, route, method, payload, idempotency_key, status, attempts, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 'pending', 0, ?)`,
    id,
    input.organizationId,
    input.route,
    input.method,
    JSON.stringify(input.payload),
    idempotencyKey,
    new Date().toISOString(),
  );
  return id;
}

export async function listSyncableCommands(
  organizationId: string,
): Promise<PendingCommand[]> {
  const database = await getDatabase();
  return database.getAllAsync<PendingCommand>(
    `SELECT * FROM pending_commands
     WHERE organization_id = ? AND status IN ('pending', 'failed') AND attempts < 5
     ORDER BY created_at ASC`,
    organizationId,
  );
}

export async function updateCommand(
  id: string,
  status: PendingCommandStatus,
  lastError: string | null,
  incrementAttempts = false,
): Promise<void> {
  const database = await getDatabase();
  await database.runAsync(
    `UPDATE pending_commands
     SET status = ?, last_error = ?,
         attempts = attempts + CASE WHEN ? THEN 1 ELSE 0 END
     WHERE id = ?`,
    status,
    lastError,
    incrementAttempts ? 1 : 0,
    id,
  );
}

export async function deleteCommand(id: string): Promise<void> {
  const database = await getDatabase();
  await database.runAsync("DELETE FROM pending_commands WHERE id = ?", id);
}

export async function getCommandSummary(
  organizationId: string,
): Promise<{ total: number; conflicts: number }> {
  const database = await getDatabase();
  const row = await database.getFirstAsync<{ total: number; conflicts: number }>(
    `SELECT COUNT(*) AS total,
            SUM(CASE WHEN status = 'conflict' THEN 1 ELSE 0 END) AS conflicts
     FROM pending_commands
     WHERE organization_id = ?`,
    organizationId,
  );
  return {
    total: row?.total ?? 0,
    conflicts: row?.conflicts ?? 0,
  };
}
