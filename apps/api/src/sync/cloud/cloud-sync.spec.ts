import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { decide, isDuplicatePayment, pushBatch, pushDecision, type Queryable } from './cloud-sync';
import { backupName, catchUp, filesToDelete, fiscalNumber, salesNumber, schemaRelation } from './rules';

describe('sincronização', () => {
  it('deixa o registro novo pendente até a nuvem existir', () => {
    const columns = readFileSync(join(__dirname, '../../database/migrations/0036_sync_columns.sql'), 'utf8');
    const outbox = readFileSync(join(__dirname, '../../database/migrations/0037_sync_outbox.sql'), 'utf8');
    expect(columns).toContain("status text NOT NULL DEFAULT 'pendente'");
    expect(outbox).toContain('INSERT INTO sync_outbox');
    expect(outbox).toContain("body := body - 'bytes'");
  });

  it('aplica a edição mais nova e guarda o conflito', () => {
    const current = { id: '1', updated_at: '2026-11-30T12:00:00.000Z', version: 2 };
    const incoming = { id: '1', updated_at: '2026-11-30T12:05:00.000Z', version: 3 };
    expect(decide('cadastro', null, incoming)).toBe('apply');
    expect(decide('cadastro', current, incoming)).toBe('conflict-apply');
    expect(decide('cadastro', incoming, current)).toBe('conflict-keep');
  });

  it('não sobrescreve saldo nem lançamento de caixa', () => {
    const current = { id: '1', updated_at: '2026-11-30T12:00:00.000Z', version: 1, quantity: '-2.0000' };
    const incoming = { id: '2', updated_at: '2026-11-30T12:01:00.000Z', version: 1, quantity: '-1.0000' };
    expect(decide('estoque', null, incoming)).toBe('movement');
    expect(decide('estoque', current, incoming)).toBe('keep');
    expect(decide('imutavel', current, { ...incoming, id: '1' })).toBe('conflict-keep');
  });

  it('desfaz o lote inteiro se o envio para no meio', async () => {
    const calls: string[] = [];
    const remote: Queryable = {
      query: async (text) => {
        calls.push(text);
        if (calls.filter((item) => item.includes('kommex_upsert_row')).length === 2) {
          throw new Error('conexão caiu');
        }
        return { rows: [] };
      },
    };
    await expect(
      pushBatch(
        remote,
        [
          { id: 'a', organization_id: 'org', table_name: 'customers', operation: 'INSERT', payload: { id: '1' } },
          { id: 'b', organization_id: 'org', table_name: 'customers', operation: 'INSERT', payload: { id: '2' } },
        ],
        'org',
      ),
    ).rejects.toThrow('conexão caiu');
    expect(calls.some((item) => item === 'COMMIT')).toBe(false);
    expect(calls.at(-1)).toBe('ROLLBACK');
  });

  it('não repete o número de outro caixa mesmo depois de dias desligado', () => {
    const caixa = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
    const retirada = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
    expect(salesNumber(caixa, 12)).toBe('PV-AAAA-000012');
    expect(salesNumber(retirada, 12)).toBe('PV-BBBB-000012');
    expect(salesNumber(caixa, 12)).not.toBe(salesNumber(retirada, 12));
    expect(salesNumber(caixa, 13)).toBe('PV-AAAA-000013');
    expect(fiscalNumber(caixa, 4)).not.toBe(fiscalNumber(retirada, 4));
    expect(backupName(new Date(2026, 10, 30, 18, 45, 10))).toBe('kommex_2026-11-30_18-45-10.backup');
  });

  it('rejeita o segundo pagamento e continua a carga até o cursor', async () => {
    const migration = readFileSync(join(__dirname, '../../database/migrations/0039_store_backup.sql'), 'utf8');
    expect(migration).toContain('sales_order_settlements_order_uq');
    expect(migration).toContain('pagamento duplicado');
    expect(isDuplicatePayment(new Error('pagamento duplicado'))).toBe(true);
    expect(pushDecision('imutavel', { id: '1', updated_at: '2026-11-30T12:00:00.000Z', version: 1 }, { id: '2' })).toBe('skip');
    const pages = [100, 100, 4];
    const rounds = await catchUp(async () => pages.shift() ?? 0);
    expect(rounds).toBe(3);
    expect(schemaRelation('0038_sync_conflicts.sql', '0039_store_backup.sql')).toBe('newer');
    expect(schemaRelation('0039_store_backup.sql', '0038_sync_conflicts.sql')).toBe('older');
    expect(filesToDelete(['kommex_2026-11-30_18-45-10.backup'], 1)).toEqual([]);
    expect(filesToDelete(['kommex_2026-11-30_10-00-00.backup', 'kommex_2026-11-30_18-45-10.backup'], 1)).toEqual([
      'kommex_2026-11-30_10-00-00.backup',
    ]);
  });
});
