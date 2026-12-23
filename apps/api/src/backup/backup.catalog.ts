const IDENTIFIER = /^[a-z_][a-z0-9_]*$/;

export interface BackupScope {
  id: string;
  label: string;
  tables: readonly string[];
}

export const BACKUP_SCOPES: readonly BackupScope[] = [
  { id: 'empresa', label: 'Empresa', tables: ['organizations', 'branches'] },
  {
    id: 'usuarios',
    label: 'Usuários e funções',
    tables: ['users', 'organization_roles', 'organization_memberships'],
  },
  { id: 'clientes', label: 'Clientes', tables: ['customers'] },
  { id: 'fornecedores', label: 'Fornecedores', tables: ['suppliers'] },
  { id: 'produtos', label: 'Produtos', tables: ['products', 'product_packages'] },
  {
    id: 'precos',
    label: 'Preços',
    tables: ['price_lists', 'price_list_items', 'price_quantity_breaks'],
  },
  {
    id: 'estoque',
    label: 'Estoque',
    tables: [
      'warehouses',
      'warehouse_locations',
      'stock_balances',
      'stock_positions',
      'inventory_movements',
      'inventory_transfers',
      'inventory_transfer_items',
      'inventory_counts',
      'inventory_count_items',
    ],
  },
  {
    id: 'vendas',
    label: 'Vendas',
    tables: ['sales_orders', 'sales_order_items', 'sales_order_sequences', 'sale_payments'],
  },
  { id: 'compras', label: 'Compras', tables: ['purchase_orders', 'purchase_order_items'] },
  {
    id: 'devolucoes',
    label: 'Devoluções',
    tables: [
      'sales_returns',
      'sales_return_items',
      'purchase_returns',
      'purchase_return_items',
      'store_vouchers',
    ],
  },
  { id: 'caixa', label: 'Caixa', tables: ['cash_registers', 'cash_sessions', 'cash_movements'] },
  {
    id: 'fiscal',
    label: 'Fiscal',
    tables: [
      'fiscal_certificates',
      'fiscal_documents',
      'fiscal_document_items',
      'fiscal_corrections',
    ],
  },
  { id: 'financeiro', label: 'Financeiro', tables: ['receivables', 'payables'] },
  { id: 'wms', label: 'WMS', tables: ['picking_tasks', 'picking_task_items', 'shipments'] },
  { id: 'impressoras', label: 'Impressoras', tables: ['printers'] },
  {
    id: 'marketplace',
    label: 'Marketplace',
    tables: [
      'marketplace_accounts',
      'marketplace_apps',
      'marketplace_media',
      'marketplace_listings',
      'marketplace_stock_outbox',
      'marketplace_order_imports',
    ],
  },
  { id: 'auditoria', label: 'Auditoria e avisos', tables: ['audit_events', 'notifications'] },
];

/** Tabelas do painel do sistema. Ficam na nuvem e não fazem parte da loja. */
export const PLATFORM_TABLES: readonly string[] = [
  'platform_operators',
  'platform_plans',
  'platform_subscriptions',
  'platform_releases',
];

const SCOPE_BY_ID = new Map(BACKUP_SCOPES.map((scope) => [scope.id, scope]));

/** Colunas que autenticam a empresa. A cópia para outro computador não as leva. */
export const REPLICA_OMITTED_COLUMNS: Readonly<Record<string, readonly string[]>> = {
  users: ['password_hash'],
  fiscal_certificates: ['pfx_sealed', 'password_sealed'],
  marketplace_accounts: ['access_token', 'refresh_token'],
  marketplace_apps: ['client_secret'],
};

export function omitReplicaSecrets(table: string, row: Record<string, unknown>): Record<string, unknown> {
  const hidden = REPLICA_OMITTED_COLUMNS[table];
  if (!hidden) return row;
  const copy = { ...row };
  for (const column of hidden) delete copy[column];
  return copy;
}

export function quoteIdentifier(name: string): string {
  if (!IDENTIFIER.test(name)) throw new Error(`Identificador inválido: ${name}`);
  return `"${name}"`;
}

export function selectList(columns: readonly { column_name: string; data_type: string }[]): string {
  if (!columns.length) throw new Error('A tabela não tem colunas.');
  return columns
    .map((column) => {
      const name = quoteIdentifier(column.column_name);
      return column.data_type === 'numeric' ? `${name}::text AS ${name}` : name;
    })
    .join(', ');
}

export function tablesFor(scopeIds: readonly string[]): string[] {
  const tables: string[] = [];
  const seen = new Set<string>();
  for (const id of scopeIds) {
    const scope = SCOPE_BY_ID.get(id);
    if (!scope) throw new Error(`Grupo desconhecido: ${id}`);
    for (const table of scope.tables) {
      if (seen.has(table)) continue;
      seen.add(table);
      tables.push(table);
    }
  }
  return tables;
}
