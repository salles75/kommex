import { createHmac, timingSafeEqual } from 'node:crypto';

export type SyncClass = 'cadastro' | 'estoque' | 'imutavel';

export type SyncTable = {
  name: string;
  kind: SyncClass;
  scope: 'organization' | 'id' | 'users';
};

// Ordem de dependência: a organização e as pessoas vêm antes do restante.
export const SYNC_TABLES: SyncTable[] = [
  { name: 'organizations', kind: 'cadastro', scope: 'id' },
  { name: 'users', kind: 'cadastro', scope: 'users' },
  { name: 'branches', kind: 'cadastro', scope: 'organization' },
  { name: 'organization_roles', kind: 'cadastro', scope: 'organization' },
  { name: 'organization_memberships', kind: 'cadastro', scope: 'organization' },
  { name: 'customers', kind: 'cadastro', scope: 'organization' },
  { name: 'suppliers', kind: 'cadastro', scope: 'organization' },
  { name: 'products', kind: 'cadastro', scope: 'organization' },
  { name: 'product_packages', kind: 'cadastro', scope: 'organization' },
  { name: 'price_lists', kind: 'cadastro', scope: 'organization' },
  { name: 'price_list_items', kind: 'cadastro', scope: 'organization' },
  { name: 'price_quantity_breaks', kind: 'cadastro', scope: 'organization' },
  { name: 'warehouses', kind: 'cadastro', scope: 'organization' },
  { name: 'warehouse_locations', kind: 'cadastro', scope: 'organization' },
  { name: 'inventory_movements', kind: 'estoque', scope: 'organization' },
  { name: 'inventory_transfers', kind: 'cadastro', scope: 'organization' },
  { name: 'inventory_transfer_items', kind: 'cadastro', scope: 'organization' },
  { name: 'inventory_counts', kind: 'cadastro', scope: 'organization' },
  { name: 'inventory_count_items', kind: 'cadastro', scope: 'organization' },
  { name: 'sales_orders', kind: 'cadastro', scope: 'organization' },
  { name: 'sales_order_items', kind: 'cadastro', scope: 'organization' },
  { name: 'sales_returns', kind: 'cadastro', scope: 'organization' },
  { name: 'sales_return_items', kind: 'cadastro', scope: 'organization' },
  { name: 'purchase_orders', kind: 'cadastro', scope: 'organization' },
  { name: 'purchase_order_items', kind: 'cadastro', scope: 'organization' },
  { name: 'purchase_returns', kind: 'cadastro', scope: 'organization' },
  { name: 'purchase_return_items', kind: 'cadastro', scope: 'organization' },
  { name: 'picking_tasks', kind: 'cadastro', scope: 'organization' },
  { name: 'picking_task_items', kind: 'cadastro', scope: 'organization' },
  { name: 'shipments', kind: 'cadastro', scope: 'organization' },
  { name: 'cash_registers', kind: 'cadastro', scope: 'organization' },
  { name: 'cash_sessions', kind: 'cadastro', scope: 'organization' },
  { name: 'cash_movements', kind: 'imutavel', scope: 'organization' },
  { name: 'sale_payments', kind: 'imutavel', scope: 'organization' },
  { name: 'sales_order_settlements', kind: 'imutavel', scope: 'organization' },
  { name: 'store_vouchers', kind: 'cadastro', scope: 'organization' },
  { name: 'receivables', kind: 'imutavel', scope: 'organization' },
  { name: 'payables', kind: 'imutavel', scope: 'organization' },
  { name: 'fiscal_certificates', kind: 'cadastro', scope: 'organization' },
  { name: 'fiscal_documents', kind: 'cadastro', scope: 'organization' },
  { name: 'fiscal_document_items', kind: 'cadastro', scope: 'organization' },
  { name: 'fiscal_corrections', kind: 'cadastro', scope: 'organization' },
  { name: 'marketplace_accounts', kind: 'cadastro', scope: 'organization' },
  { name: 'marketplace_apps', kind: 'cadastro', scope: 'organization' },
  { name: 'marketplace_listings', kind: 'cadastro', scope: 'organization' },
  { name: 'marketplace_order_imports', kind: 'cadastro', scope: 'organization' },
  { name: 'audit_events', kind: 'imutavel', scope: 'organization' },
];

const TABLES = new Map(SYNC_TABLES.map((table) => [table.name, table]));

export function syncTable(name: string): SyncTable | null {
  return TABLES.get(name) ?? null;
}

export type SyncRow = {
  id: string;
  updated_at?: string;
  version?: number;
  quantity?: string;
  created_at?: string;
  device_id?: string | null;
};

export const DIFFERENT_RECORD =
  'O mesmo identificador pertence a outro registro. O cadastro existente foi mantido.';

function identityText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim().toLowerCase();
}

function identityTime(value: unknown): string {
  if (value instanceof Date) return String(value.getTime());
  if (typeof value !== 'string' || !value.trim()) return '';
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? value.trim() : String(parsed);
}

// O id sozinho não identifica o cadastro. Dois computadores podem gravar dois registros diferentes com o mesmo id.
export function sameCreation(current: SyncRow, incoming: SyncRow): boolean {
  if (identityText(current.device_id) !== identityText(incoming.device_id)) return false;
  return identityTime(current.created_at) === identityTime(incoming.created_at);
}

export type SyncDecision = 'apply' | 'keep' | 'conflict-apply' | 'conflict-keep' | 'movement';

function stamp(row: SyncRow): number {
  const parsed = Date.parse(row.updated_at ?? '');
  return Number.isNaN(parsed) ? 0 : parsed;
}

export function incomingWins(current: SyncRow, incoming: SyncRow): boolean {
  const currentStamp = stamp(current);
  const incomingStamp = stamp(incoming);
  if (incomingStamp > currentStamp) return true;
  if (incomingStamp < currentStamp) return false;
  return (incoming.version ?? 0) > (current.version ?? 0);
}

export function decide(kind: SyncClass, current: SyncRow | null, incoming: SyncRow): SyncDecision {
  if (!current) return kind === 'estoque' ? 'movement' : 'apply';
  if (!sameCreation(current, incoming)) return 'conflict-keep';
  if (kind === 'estoque') return 'keep';
  if (kind === 'imutavel') return 'conflict-keep';
  const changed = (current.version ?? 0) !== (incoming.version ?? 0);
  if (incomingWins(current, incoming)) return changed ? 'conflict-apply' : 'apply';
  return changed ? 'conflict-keep' : 'keep';
}

export type Queryable = {
  query: (text: string, params?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }>;
};

export type OutboxRow = {
  id: string;
  organization_id: string | null;
  table_name: string;
  operation: string;
  payload: Record<string, unknown>;
};

export function backoffSeconds(attempts: number): number {
  return Math.min(900, 2 ** Math.max(attempts, 1));
}

export async function pushBatch(remote: Queryable, rows: OutboxRow[], organizationId: string): Promise<void> {
  await remote.query('BEGIN');
  try {
    await remote.query(`SELECT set_config('app.organization_id', $1, true)`, [organizationId]);
    await remote.query(`SELECT set_config('kommex.sync_apply', '1', true)`, []);
    for (const row of rows) {
      await remote.query('SELECT kommex_upsert_row($1, $2::jsonb, $3)', [
        row.table_name,
        JSON.stringify(row.payload),
        row.operation,
      ]);
    }
    await remote.query('COMMIT');
  } catch (error) {
    await remote.query('ROLLBACK');
    throw error;
  }
}

export function pushDecision(kind: SyncClass, cloud: SyncRow | null, local: SyncRow): 'apply' | 'skip' | 'collision' {
  if (!cloud) return 'apply';
  if (!sameCreation(cloud, local)) return 'collision';
  if (kind === 'estoque' || kind === 'imutavel') return 'skip';
  return incomingWins(cloud, local) ? 'apply' : 'skip';
}

export function isDuplicatePayment(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return message.includes('pagamento duplicado') || message.includes('sales_order_settlements_order_uq');
}

export function pullFilter(table: SyncTable): string {
  if (table.scope === 'id') return 't.updated_at > $1 AND t.id = $2';
  if (table.scope === 'users') {
    return `t.updated_at > $1 AND t.id IN (SELECT user_id FROM organization_memberships WHERE organization_id = $2)`;
  }
  return 't.updated_at > $1 AND t.organization_id = $2';
}

export function postgresCode(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string') return code;
  }
  return '';
}

export function signRelay(secret: string, stamp: string, body: string): string {
  return createHmac('sha256', secret).update(`${stamp}.${body}`).digest('hex');
}

export function relaySignatureMatches(
  secret: string,
  stamp: string,
  body: string,
  signature: string,
  now = Date.now(),
): boolean {
  if (!/^\d{10,16}$/.test(stamp)) return false;
  const value = Number(stamp);
  if (!Number.isFinite(value) || Math.abs(now - value) > 120_000) return false;
  if (!/^[0-9a-f]{64}$/i.test(signature)) return false;
  const expected = signRelay(secret, stamp, body);
  return timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(signature, 'hex'));
}
