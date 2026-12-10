import { Logger } from '@nestjs/common';

import {
  DIFFERENT_RECORD,
  isDuplicatePayment,
  pushDecision,
  sameCreation,
  syncTable,
  type OutboxRow,
  type Queryable,
  type SyncRow,
} from './cloud-sync';

const logger = new Logger('SyncRelay');

export type RelayBatch = {
  accepted: string[];
  skipped: string[];
  waiting: string[];
};

// Aplica a fila do cliente no principal sem trocar o id. Edição do mesmo cadastro entra. Outro cadastro com o mesmo id fica registrado e não substitui.
export async function acceptClientRows(client: Queryable, rows: OutboxRow[]): Promise<RelayBatch> {
  const accepted: string[] = [];
  const skipped: string[] = [];
  const waiting: string[] = [];
  const existing = await client.query('SELECT id FROM organizations');
  const known = new Set(existing.rows.map((row) => String(row.id)));
  for (const row of rows.slice(0, 50)) {
    const table = syncTable(row.table_name);
    const payloadId = typeof row.payload?.id === 'string' ? row.payload.id : '';
    if (!table || !row.id || !payloadId) continue;
    if (row.operation !== 'INSERT' && row.operation !== 'UPDATE' && row.operation !== 'DELETE') continue;
    const organizationId = row.organization_id ?? (table.name === 'organizations' ? payloadId : null);
    if (table.name !== 'users' && table.name !== 'organizations' && (!organizationId || !known.has(organizationId))) {
      continue;
    }
    await client.query('SAVEPOINT row_sync');
    let current: SyncRow | null = null;
    const clean: Record<string, unknown> = { ...row.payload };
    delete clean.bytes;
    try {
      const found = await client.query(`SELECT to_jsonb(t) AS row FROM ${table.name} t WHERE id = $1`, [payloadId]);
      current = (found.rows[0]?.row as SyncRow | undefined) ?? null;
      const ledger = table.kind === 'estoque' || table.kind === 'imutavel';
      const incoming = clean as SyncRow;
      const decision =
        row.operation === 'DELETE'
          ? current && !sameCreation(current, incoming)
            ? 'collision'
            : ledger
              ? 'skip'
              : 'apply'
          : pushDecision(table.kind, current, incoming);
      if (decision === 'collision') {
        await client.query('RELEASE SAVEPOINT row_sync');
        skipped.push(row.id);
        await client.query(
          `INSERT INTO sync_conflicts (organization_id, table_name, record_id, local_payload, remote_payload, reason)
           VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6)`,
          [organizationId, table.name, payloadId, current ? JSON.stringify(current) : null, JSON.stringify(clean), DIFFERENT_RECORD],
        );
        continue;
      }
      if (decision === 'skip') {
        await client.query('RELEASE SAVEPOINT row_sync');
        accepted.push(row.id);
        continue;
      }
      await client.query('SELECT kommex_upsert_row($1, $2::jsonb, $3)', [
        table.name,
        JSON.stringify(clean),
        row.operation,
      ]);
      if (table.kind === 'estoque' && !current && row.operation !== 'DELETE') {
        await client.query('SELECT kommex_apply_movement_delta($1::jsonb)', [JSON.stringify(clean)]);
      }
      await client.query(
        `INSERT INTO sync_outbox (organization_id, table_name, record_id, operation, payload)
         VALUES ($1, $2, $3, $4, $5::jsonb)`,
        [organizationId, table.name, payloadId, row.operation, JSON.stringify(clean)],
      );
      if (table.name === 'organizations') known.add(payloadId);
      await client.query('RELEASE SAVEPOINT row_sync');
      accepted.push(row.id);
    } catch (error) {
      await client.query('ROLLBACK TO SAVEPOINT row_sync');
      const message = error instanceof Error ? error.message : 'falha';
      logger.warn(JSON.stringify({ event: 'sync.inbox.row', table: table.name, id: payloadId, message: message.slice(0, 180) }));
      if (isDuplicatePayment(error) || message.includes('is append-only')) {
        skipped.push(row.id);
        await client.query(
          `INSERT INTO sync_conflicts (organization_id, table_name, record_id, local_payload, remote_payload, reason)
           VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6)`,
          [
            organizationId,
            table.name,
            payloadId,
            JSON.stringify(clean),
            current ? JSON.stringify(current) : null,
            isDuplicatePayment(error)
              ? 'Pagamento duplicado rejeitado no computador principal.'
              : 'O lançamento já existe e não foi reescrito.',
          ],
        );
        continue;
      }
      waiting.push(row.id);
    }
  }
  return { accepted, skipped, waiting };
}
