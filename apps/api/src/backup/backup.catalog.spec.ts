import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { BACKUP_SCOPES, omitReplicaSecrets, quoteIdentifier, selectList, tablesFor } from './backup.catalog';

describe('backup catalog', () => {
  it('covers every table in the schema', () => {
    const schema = readFileSync(join(__dirname, '../database/schema.ts'), 'utf8');
    const declared = [...schema.matchAll(/pgTable\(\s*'([^']+)'/g)].map((match) => match[1]);
    const covered = BACKUP_SCOPES.flatMap((scope) => scope.tables);
    expect(declared.sort()).toEqual([...covered].sort());
  });

  it('keeps money as text and rejects an unknown group', () => {
    expect(
      selectList([
        { column_name: 'amount', data_type: 'numeric' },
        { column_name: 'name', data_type: 'character varying' },
      ]),
    ).toBe('"amount"::text AS "amount", "name"');
    expect(quoteIdentifier('sales_orders')).toBe('"sales_orders"');
    expect(() => quoteIdentifier('sales_orders;drop')).toThrow();
    expect(tablesFor(['clientes', 'vendas'])).toEqual([
      'customers',
      'sales_orders',
      'sales_order_items',
      'sales_order_sequences',
      'sale_payments',
    ]);
    expect(() => tablesFor(['inexistente'])).toThrow(/desconhecido/);
  });

  it('removes credentials from a replica row and leaves the backup row intact', () => {
    const user = { id: '1', email: 'a@example.com', password_hash: 'hash' };
    expect(omitReplicaSecrets('users', user)).toEqual({ id: '1', email: 'a@example.com' });
    expect(user.password_hash).toBe('hash');
    expect(omitReplicaSecrets('customers', { id: '2', name: 'Ana' })).toEqual({ id: '2', name: 'Ana' });
    expect(
      omitReplicaSecrets('fiscal_certificates', { id: '3', pfx_sealed: 'pfx', password_sealed: 'pwd' }),
    ).toEqual({ id: '3' });
    expect(
      omitReplicaSecrets('marketplace_accounts', { id: '4', access_token: 'a', refresh_token: 'r' }),
    ).toEqual({ id: '4' });
    expect(omitReplicaSecrets('marketplace_apps', { id: '5', client_secret: 's' })).toEqual({ id: '5' });
  });
});
