import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { BACKUP_SCOPES, quoteIdentifier, selectList, tablesFor } from './backup.catalog';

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
});
