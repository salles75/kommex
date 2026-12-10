import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { decide, isDuplicatePayment, postgresCode, pushBatch, pushDecision, relaySignatureMatches, sameCreation, signRelay, type Queryable } from './cloud-sync';
import { acceptClientRows } from './relay';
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

  it('confere a assinatura da rede e recusa corpo ou prazo trocados', () => {
    const secret = 'a'.repeat(64);
    const body = JSON.stringify({ rows: [{ id: '11111111-1111-1111-1111-111111111111' }] });
    const stamp = String(Date.now());
    const sign = signRelay(secret, stamp, body);
    expect(relaySignatureMatches(secret, stamp, body, sign)).toBe(true);
    expect(relaySignatureMatches(secret, stamp, `${body} `, sign)).toBe(false);
    expect(relaySignatureMatches('b'.repeat(64), stamp, body, sign)).toBe(false);
    expect(relaySignatureMatches(secret, stamp, body, sign, Date.now() + 180_000)).toBe(false);
    expect(postgresCode({ code: '28P01' })).toBe('28P01');
    expect(postgresCode(new Error('falha'))).toBe('');
  });

  it('mantém o id que já existe e grava o id novo sem inventar outro', async () => {
    const calls: Array<{ text: string; params?: unknown[] }> = [];
    const client: Queryable = {
      query: async (text, params) => {
        calls.push({ text, params });
        if (text === 'SELECT id FROM organizations') return { rows: [{ id: 'org' }] };
        if (text.includes('customers') && text.includes('to_jsonb')) {
          return { rows: [{ row: { id: 'cust', updated_at: '2026-12-01T00:00:00.000Z', version: 3 } }] };
        }
        if (text.includes('products') && text.includes('to_jsonb')) return { rows: [] };
        return { rows: [] };
      },
    };
    const result = await acceptClientRows(client, [
      {
        id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
        organization_id: 'org',
        table_name: 'customers',
        operation: 'UPDATE',
        payload: { id: 'cust', updated_at: '2026-11-01T00:00:00.000Z', version: 1 },
      },
      {
        id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
        organization_id: 'org',
        table_name: 'products',
        operation: 'INSERT',
        payload: { id: 'prod-offline', updated_at: '2026-12-02T00:00:00.000Z', version: 1 },
      },
    ]);
    expect(result.accepted).toEqual([
      'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
    ]);
    const writes = calls.filter((call) => call.text.includes('kommex_upsert_row'));
    expect(writes).toHaveLength(1);
    expect(writes[0]?.params?.[1]).toContain('prod-offline');
    const queued = calls.filter((call) => call.text.includes('INSERT INTO sync_outbox'));
    expect(queued).toHaveLength(1);
    expect(queued[0]?.params?.[2]).toBe('prod-offline');
  });

  it('não troca um cadastro por outro só porque o id coincide', async () => {
    const created = '2026-12-10T12:00:00.000Z';
    const stored = {
      id: 'cust',
      device_id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      created_at: created,
      updated_at: '2026-12-10T12:00:00.000Z',
      version: 1,
    };
    const other = {
      id: 'cust',
      device_id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
      created_at: '2026-12-10T15:00:00.000Z',
      updated_at: '2026-12-10T15:05:00.000Z',
      version: 4,
    };
    const edited = { ...stored, updated_at: '2026-12-10T18:00:00.000Z', version: 2 };
    expect(sameCreation(stored, other)).toBe(false);
    expect(sameCreation(stored, edited)).toBe(true);
    expect(pushDecision('cadastro', stored, other)).toBe('collision');
    expect(pushDecision('cadastro', stored, edited)).toBe('apply');
    expect(decide('cadastro', stored, other)).toBe('conflict-keep');
    expect(decide('estoque', stored, other)).toBe('conflict-keep');

    const calls: string[] = [];
    const client: Queryable = {
      query: async (text) => {
        calls.push(text);
        if (text === 'SELECT id FROM organizations') return { rows: [{ id: 'org' }] };
        if (text.includes('to_jsonb')) return { rows: [{ row: stored }] };
        return { rows: [] };
      },
    };
    const result = await acceptClientRows(client, [
      {
        id: 'cccccccc-cccc-cccc-cccc-cccccccccccc',
        organization_id: 'org',
        table_name: 'customers',
        operation: 'INSERT',
        payload: other,
      },
    ]);
    expect(result.skipped).toEqual(['cccccccc-cccc-cccc-cccc-cccccccccccc']);
    expect(result.accepted).toEqual([]);
    expect(calls.some((text) => text.includes('kommex_upsert_row'))).toBe(false);
    expect(calls.some((text) => text.includes('INSERT INTO sync_conflicts'))).toBe(true);
  });
});
