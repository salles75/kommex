import type { PoolClient } from 'pg';

import type { CompanySnapshot } from '../backup/backup.service';
import { quoteIdentifier, tablesFor, BACKUP_SCOPES } from '../backup/backup.catalog';

interface ColumnInfo {
  column_name: string;
  data_type: string;
  udt_name: string;
}

export async function replaceCompany(client: PoolClient, snapshot: CompanySnapshot): Promise<void> {
  const local = await client.query<{ id: string }>(
    `SELECT id FROM organizations WHERE active ORDER BY created_at LIMIT 1`,
  );
  const localId = local.rows[0]?.id;
  if (!localId) throw new Error('Este computador ainda não tem empresa.');
  const userIds = await client.query<{ user_id: string }>(
    `SELECT user_id FROM organization_memberships WHERE organization_id = $1`,
    [localId],
  );
  const tables = tablesFor(BACKUP_SCOPES.map((scope) => scope.id)).filter(
    (table) => table !== 'users' && table !== 'organizations',
  );
  for (const table of [...tables].reverse()) {
    await client.query(`DELETE FROM ${quoteIdentifier(table)} WHERE ${quoteIdentifier('organization_id')} = $1`, [
      localId,
    ]);
  }
  if (userIds.rows.length) {
    await client.query(`DELETE FROM ${quoteIdentifier('users')} WHERE ${quoteIdentifier('id')} = ANY($1::uuid[])`, [
      userIds.rows.map((row) => row.user_id),
    ]);
  }
  await client.query(`DELETE FROM ${quoteIdentifier('organizations')} WHERE ${quoteIdentifier('id')} = $1`, [localId]);

  const insertOrder = tablesFor(BACKUP_SCOPES.map((scope) => scope.id));
  for (const table of insertOrder) {
    const rows = Array.isArray(snapshot.tables[table]) ? snapshot.tables[table] : [];
    if (!rows.length) continue;
    const columns = await client.query<ColumnInfo>(
      `SELECT column_name, data_type, udt_name
       FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = $1
       ORDER BY ordinal_position`,
      [table],
    );
    await insertRows(client, table, columns.rows, rows);
  }
}

async function insertRows(
  client: PoolClient,
  table: string,
  columns: ColumnInfo[],
  rows: unknown[],
): Promise<void> {
  const usable = columns.filter((column) =>
    rows.some((row) => isRecord(row) && Object.prototype.hasOwnProperty.call(row, column.column_name)),
  );
  if (!usable.length) return;
  const chunkSize = Math.max(1, Math.floor(60000 / usable.length));
  for (let index = 0; index < rows.length; index += chunkSize) {
    const chunk = rows.slice(index, index + chunkSize).filter(isRecord);
    if (!chunk.length) continue;
    const values: unknown[] = [];
    const groups = chunk.map((row) => {
      const marks = usable.map((column) => {
        values.push(bindValue(row[column.column_name], column));
        return `$${values.length}${cast(column)}`;
      });
      return `(${marks.join(', ')})`;
    });
    const names = usable.map((column) => quoteIdentifier(column.column_name)).join(', ');
    await client.query(
      `INSERT INTO ${quoteIdentifier(table)} (${names}) VALUES ${groups.join(', ')}`,
      values,
    );
  }
}

function bindValue(value: unknown, column: ColumnInfo): unknown {
  if (value == null) return null;
  if (column.data_type === 'jsonb' || column.data_type === 'json' || column.udt_name === 'jsonb') {
    return JSON.stringify(value);
  }
  return value;
}

function cast(column: ColumnInfo): string {
  if (column.data_type === 'jsonb' || column.udt_name === 'jsonb') return '::jsonb';
  if (column.data_type === 'json' || column.udt_name === 'json') return '::json';
  if (column.data_type === 'ARRAY') {
    const name = column.udt_name.startsWith('_') ? column.udt_name.slice(1) : column.udt_name;
    return /^[a-z_][a-z0-9_]*$/.test(name) ? `::${name}[]` : '';
  }
  return '';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}
