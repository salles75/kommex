import { HttpException, HttpStatus, Injectable, Logger, OnModuleDestroy, OnModuleInit, UnauthorizedException } from '@nestjs/common';
import { verify } from 'argon2';
import { Pool, type PoolClient } from 'pg';

import { environment } from '../../config/environment';
import { DatabaseService, applySqlMigrations, poolConfig } from '../../database/database.service';
import { StoreGate, SyncClock } from '../../database/store-gate';
import { StoreBackupService } from '../../backup/store-backup.service';
import { thisMachine } from '../../tenants/base-computer';
import { LanDirectory } from '../lan-directory';
import { catchUp } from './rules';
import { acceptClientRows, type RelayBatch } from './relay';
import {
  SYNC_TABLES,
  backoffSeconds,
  DIFFERENT_RECORD,
  decide,
  isDuplicatePayment,
  pullFilter,
  pushDecision,
  relaySignatureMatches,
  sameCreation,
  signRelay,
  postgresCode,
  syncTable,
  type OutboxRow,
  type Queryable,
  type SyncClass,
  type SyncRow,
} from './cloud-sync';

function skipReason(table: string, kind: SyncClass): string {
  if (table === 'sale_payments' || table === 'sales_order_settlements') return 'Pagamento duplicado rejeitado na nuvem.';
  if (kind === 'imutavel') return 'O lançamento já existe na nuvem e não foi reescrito.';
  return 'A nuvem está mais nova. O envio local foi mantido só neste computador.';
}

function iso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string' && value.trim()) return value;
  return '1970-01-01T00:00:00.000Z';
}

type Note = {
  organizationId: string | null;
  table: string;
  id: string;
  local: unknown;
  remote: unknown;
  reason: string;
};

export type SyncStatus = {
  configured: boolean;
  online: boolean;
  ready: boolean;
  opening: boolean;
  maintenance: boolean;
  consult: boolean;
  phase: 'local' | 'offline' | 'sincronizando' | 'em-dia';
  pending: number;
  lastSyncAt: string | null;
  lastError: string | null;
  progress: number;
  alerts: Array<{ kind: 'payment' | 'stock'; reason: string; createdAt: string }>;
  backup: Awaited<ReturnType<StoreBackupService['summary']>>;
};

@Injectable()
export class CloudSyncService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CloudSyncService.name);
  private remote: Pool | null = null;
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private attempts = 0;
  private nextRunAt = 0;
  private online = false;
  private lastError: string | null = null;
  private progress = 0;
  private reconcile: 'merge' | 'local' | null = null;
  private paused = false;
  private relayOnline = false;
  private principalUrl: string | null = null;
  private principalSeenAt = 0;

  constructor(
    private readonly database: DatabaseService,
    private readonly gate: StoreGate,
    private readonly clock: SyncClock,
    private readonly backups: StoreBackupService,
    private readonly lan: LanDirectory,
  ) {}

  async onModuleInit(): Promise<void> {
    this.clock.bind(() => this.cycle());
    if (environment().KOMMEX_PRINCIPAL === false) {
      this.startRelay();
      return;
    }
    const url = environment().SYNC_DATABASE_URL;
    if (!url) return;
    this.remote = new Pool(poolConfig(url));
    try {
      const client = await this.remote.connect();
      try {
        await applySqlMigrations(client, this.logger);
      } finally {
        client.release();
      }
    } catch (error) {
      this.online = false;
      this.lastError = 'A nuvem não respondeu.';
      this.logger.warn(
        JSON.stringify({
          event: 'sync.offline',
          message: error instanceof Error ? error.message : 'A nuvem não respondeu.',
        }),
      );
    }
    this.gate.opening = true;
    const seconds = environment().SYNC_INTERVAL_SECONDS;
    this.timer = setInterval(() => {
      void this.cycle();
    }, seconds * 1000);
    this.timer.unref?.();
    void this.cycle().finally(() => {
      this.gate.opening = false;
      void this.backups.runIfDue().catch(() => undefined);
    });
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    void this.remote?.end();
  }

  async status(): Promise<SyncStatus> {
    const relay = environment().KOMMEX_PRINCIPAL === false;
    const configured = relay || Boolean(environment().SYNC_DATABASE_URL);
    const pending = await this.pendingCount();
    const lastSyncAt = await this.lastSync();
    const opening = this.gate.opening;
    const online = relay ? this.relayOnline : configured && this.online;
    const phase = !configured
      ? 'local'
      : !online
        ? 'offline'
        : opening || this.running || pending > 0
          ? 'sincronizando'
          : 'em-dia';
    return {
      configured,
      online,
      ready: !opening,
      opening,
      maintenance: this.gate.maintenance,
      consult: this.gate.consult,
      phase,
      pending,
      lastSyncAt,
      lastError: this.lastError,
      progress: this.progress,
      alerts: await this.alerts(),
      backup: await this.backups.summary().catch(() => null),
    };
  }

  assertRelay(stamp: string, signature: string, body: string): void {
    if (environment().KOMMEX_PRINCIPAL !== true || !relaySignatureMatches(environment().APP_SECRETS_KEY, stamp, body, signature)) {
      throw new UnauthorizedException('A assinatura da rede não confere.');
    }
  }

  async acceptClientBatch(rows: OutboxRow[]): Promise<RelayBatch> {
    if (environment().KOMMEX_PRINCIPAL !== true) return { accepted: [], skipped: [], waiting: [] };
    const client = await this.database.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT set_config('kommex.sync_apply', '1', true)`);
      const result = await acceptClientRows(client as Queryable, rows);
      await client.query('COMMIT');
      if (result.accepted.length || result.skipped.length || result.waiting.length) {
        this.logger.log(
          JSON.stringify({
            event: 'sync.inbox',
            accepted: result.accepted.length,
            skipped: result.skipped.length,
            waiting: result.waiting.length,
          }),
        );
      }
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async feed(organizationId: string, tableName: string, since: string): Promise<Array<Record<string, unknown>>> {
    if (environment().KOMMEX_PRINCIPAL !== true) return [];
    const table = syncTable(tableName);
    if (!table || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(organizationId)) return [];
    const owns = await this.database.pool.query('SELECT 1 FROM organizations WHERE id = $1', [organizationId]);
    if (!owns.rowCount) return [];
    const found = await this.database.pool.query<{ row: Record<string, unknown> }>(
      `SELECT to_jsonb(t) - 'bytes' AS row FROM ${table.name} t WHERE ${pullFilter(table)} ORDER BY t.updated_at ASC LIMIT 100`,
      [sinceStamp(since), organizationId],
    );
    return found.rows.map((entry) => entry.row);
  }

  async cycle(): Promise<void> {
    if (environment().KOMMEX_PRINCIPAL === false) {
      await this.deliverToPrincipal();
      return;
    }
    if (!this.remote || this.running || Date.now() < this.nextRunAt || this.gate.maintenance) return;
    this.running = true;
    try {
      await this.readControl();
      if (this.paused || this.gate.consult) return;
      if (!(await this.reachable())) {
        this.online = false;
        this.attempts += 1;
        this.nextRunAt = Date.now() + backoffSeconds(this.attempts) * 1000;
        this.lastError = 'A nuvem não respondeu.';
        this.logger.warn(JSON.stringify({ event: 'sync.offline', attempts: this.attempts }));
        return;
      }
      this.online = true;
      await catchUp(async () => {
        this.progress += 1;
        if (this.reconcile === 'merge') {
          const pulled = await this.pull();
          await this.push();
          return pulled;
        }
        await this.push();
        return this.pull();
      });
      if (this.reconcile) {
        await this.database.pool.query(`DELETE FROM sync_control WHERE key = 'reconcile'`);
        this.reconcile = null;
      }
      if (environment().KOMMEX_PRINCIPAL) await this.claimBaseComputer();
      await this.touchWorker();
      this.attempts = 0;
      this.nextRunAt = 0;
      this.lastError = null;
      this.logger.log(JSON.stringify({ event: 'sync.ok', progress: this.progress }));
    } catch (error) {
      this.attempts += 1;
      this.nextRunAt = Date.now() + backoffSeconds(this.attempts) * 1000;
      this.lastError = error instanceof Error ? error.message : 'A sincronização falhou.';
      this.logger.warn(JSON.stringify({ event: 'sync.error', message: this.lastError, attempts: this.attempts }));
    } finally {
      this.running = false;
    }
  }

  private async reachable(): Promise<boolean> {
    if (!this.remote) return false;
    let client: Queryable & { release: () => void } | null = null;
    try {
      client = await this.remote.connect();
      await client.query('SELECT 1');
      return true;
    } catch {
      return false;
    } finally {
      client?.release();
    }
  }

  private async readControl(): Promise<void> {
    const found = await this.database.pool.query<{ key: string; value: string }>(
      `SELECT key, value FROM sync_control WHERE key IN ('pause', 'reconcile', 'consult')`,
    );
    const map = new Map(found.rows.map((row) => [row.key, row.value]));
    this.paused = map.get('pause') === '1';
    this.gate.consult = map.get('consult') === '1';
    const mode = map.get('reconcile');
    this.reconcile = mode === 'local' || mode === 'merge' ? mode : null;
  }

  private async push(): Promise<void> {
    const remote = this.remote;
    if (!remote) return;
    const pending = await this.database.pool.query<{
      id: string;
      organization_id: string | null;
      table_name: string;
      operation: string;
      payload: Record<string, unknown>;
    }>(
      `SELECT id, organization_id, table_name, operation, payload
       FROM sync_outbox
       WHERE status <> 'enviado' AND next_attempt_at <= now()
       ORDER BY created_at
       LIMIT 50`,
    );
    const groups = new Map<string, OutboxRow[]>();
    const fallback = (await this.organizationIds())[0] ?? null;
    for (const row of pending.rows) {
      if (!syncTable(row.table_name)) continue;
      const organizationId = row.organization_id ?? (await this.organizationOf(row, fallback));
      if (!organizationId) continue;
      const list = groups.get(organizationId) ?? [];
      list.push({ ...row, organization_id: organizationId });
      groups.set(organizationId, list);
    }
    for (const [organizationId, rows] of groups) {
      await this.pushGroup(remote, organizationId, rows);
    }
  }

  private async pushGroup(remote: Pool, organizationId: string, rows: OutboxRow[]): Promise<void> {
    const client = await remote.connect();
    const notes: Note[] = [];
    const sent: string[] = [];
    const conflicts: string[] = [];
    try {
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.organization_id', $1, true)`, [organizationId]);
      await client.query(`SELECT set_config('kommex.sync_apply', '1', true)`, []);
      for (const row of rows) {
        await client.query('SAVEPOINT row_sync');
        try {
          const found = await client.query<{ row: SyncRow }>(
            `SELECT to_jsonb(t) AS row FROM ${row.table_name} t WHERE id = $1`,
            [row.payload.id],
          );
          const cloud = found.rows[0]?.row ?? null;
          const table = syncTable(row.table_name);
          const payload = row.payload as SyncRow;
          const collided = cloud != null && !sameCreation(cloud, payload);
          const decision = collided
            ? 'collision'
            : row.operation === 'DELETE' || this.reconcile === 'local'
              ? 'apply'
              : pushDecision(table?.kind ?? 'cadastro', cloud, payload);
          if (decision === 'skip' || decision === 'collision') {
            notes.push({
              organizationId,
              table: row.table_name,
              id: String(row.payload.id),
              local: row.payload,
              remote: cloud,
              reason:
                decision === 'collision' ? DIFFERENT_RECORD : skipReason(row.table_name, table?.kind ?? 'cadastro'),
            });
            conflicts.push(row.id);
            await client.query('RELEASE SAVEPOINT row_sync');
            continue;
          }
          await client.query('SELECT kommex_upsert_row($1, $2::jsonb, $3)', [
            row.table_name,
            JSON.stringify(row.payload),
            row.operation,
          ]);
          await client.query('RELEASE SAVEPOINT row_sync');
          sent.push(row.id);
        } catch (error) {
          await client.query('ROLLBACK TO SAVEPOINT row_sync');
          if (!isDuplicatePayment(error)) throw error;
          notes.push({
            organizationId,
            table: row.table_name,
            id: String(row.payload.id),
            local: row.payload,
            remote: null,
            reason: 'Pagamento duplicado rejeitado na nuvem.',
          });
          conflicts.push(row.id);
        }
      }
      await client.query('COMMIT');
      if (sent.length) await this.markSent(sent);
      if (conflicts.length) await this.markConflict(conflicts);
      for (const note of notes) await this.recordConflict(this.database.pool, note.table, note as unknown as Record<string, unknown>, null, note.reason, note);
      this.logger.log(JSON.stringify({ event: 'sync.push', organizationId, count: sent.length, conflicts: conflicts.length }));
    } catch (error) {
      await client.query('ROLLBACK');
      const message = error instanceof Error ? error.message : 'Falha ao enviar o lote.';
      await this.markFailed(rows.map((row) => row.id), message);
      throw error;
    } finally {
      client.release();
    }
  }

  private async pull(): Promise<number> {
    const remote = this.remote;
    if (!remote) return 0;
    let peak = 0;
    const organizations = await this.organizationIds();
    for (const organizationId of organizations) {
      for (const table of SYNC_TABLES) {
        const count = await this.pullTable(remote, organizationId, table.name);
        if (count > peak) peak = count;
      }
    }
    return peak;
  }

  private async pullTable(remote: Pool, organizationId: string, tableName: string): Promise<number> {
    const table = syncTable(tableName);
    if (!table) return 0;
    const cursor = await this.cursor(tableName);
    const remoteClient = await remote.connect();
    try {
      await remoteClient.query('BEGIN');
      await remoteClient.query(`SELECT set_config('app.organization_id', $1, true)`, [organizationId]);
      const found = await remoteClient.query<{ row: SyncRow & Record<string, unknown> }>(
        `SELECT to_jsonb(t) AS row FROM ${table.name} t WHERE ${pullFilter(table)} ORDER BY t.updated_at ASC LIMIT 100`,
        [cursor, organizationId],
      );
      await remoteClient.query('COMMIT');
      await this.applyPulled(table.kind, table.name, found.rows.map((entry) => entry.row));
      return found.rows.length;
    } catch (error) {
      await remoteClient.query('ROLLBACK');
      throw error;
    } finally {
      remoteClient.release();
    }
  }

  private async organizationOf(row: OutboxRow, fallback: string | null): Promise<string | null> {
    if (row.table_name !== 'users') return fallback;
    const found = await this.database.pool.query<{ organization_id: string }>(
      'SELECT organization_id FROM organization_memberships WHERE user_id = $1 LIMIT 1',
      [row.payload.id],
    );
    return found.rows[0]?.organization_id ?? fallback;
  }

  private async applyPulled(
    kind: SyncClass,
    tableName: string,
    rows: Array<SyncRow & Record<string, unknown>>,
    cursorKey = tableName,
  ): Promise<void> {
    if (!rows.length) return;
    const client = await this.database.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT set_config('kommex.sync_apply', '1', true)`);
      let latest = await this.cursor(cursorKey);
      for (const incoming of rows) {
        const currentResult = await client.query<{ row: SyncRow }>(
          `SELECT to_jsonb(t) AS row FROM ${tableName} t WHERE id = $1`,
          [incoming.id],
        );
        const current = currentResult.rows[0]?.row ?? null;
        if (this.reconcile === 'local') {
          if (!current) {
            await this.recordConflict(client, tableName, incoming, null, 'A nuvem tem um registro que não está neste backup.');
          }
        } else {
          const decision = decide(kind, current, incoming);
          if (decision === 'movement') {
            await client.query('SAVEPOINT movement_delta');
            try {
              await client.query('SELECT kommex_upsert_row($1, $2::jsonb, $3)', [tableName, JSON.stringify(incoming), 'INSERT']);
              await client.query('SELECT kommex_apply_movement_delta($1::jsonb)', [JSON.stringify(incoming)]);
              await client.query('RELEASE SAVEPOINT movement_delta');
            } catch (error) {
              await client.query('ROLLBACK TO SAVEPOINT movement_delta');
              const reason = isDuplicatePayment(error)
                ? 'Pagamento duplicado rejeitado na nuvem.'
                : 'O movimento não coube no saldo local.';
              await this.recordConflict(client, tableName, incoming, current, reason);
              this.logger.warn(JSON.stringify({ event: 'sync.stock', table: tableName, id: incoming.id }));
            }
          } else if (decision === 'apply' || decision === 'conflict-apply') {
            try {
              await client.query('SAVEPOINT pull_row');
              await client.query('SELECT kommex_upsert_row($1, $2::jsonb, $3)', [tableName, JSON.stringify(incoming), 'INSERT']);
              await client.query('RELEASE SAVEPOINT pull_row');
            } catch (error) {
              await client.query('ROLLBACK TO SAVEPOINT pull_row');
              if (!isDuplicatePayment(error)) throw error;
              await this.recordConflict(client, tableName, incoming, current, 'Pagamento duplicado rejeitado na nuvem.');
            }
          }
          if (decision === 'conflict-apply' || decision === 'conflict-keep') {
            const different = current != null && !sameCreation(current, incoming);
            await this.recordConflict(
              client,
              tableName,
              incoming,
              current,
              different
                ? DIFFERENT_RECORD
                : decision === 'conflict-keep'
                  ? 'O registro local foi mantido. Lançamento imutável ou versão mais nova.'
                  : 'A versão mais nova substituiu a local.',
            );
          }
        }
        if (incoming.updated_at && incoming.updated_at > latest) latest = incoming.updated_at;
      }
      await client.query(
        `INSERT INTO sync_state (table_name, cursor_at, updated_at)
         VALUES ($1, $2, now())
         ON CONFLICT (table_name) DO UPDATE SET cursor_at = EXCLUDED.cursor_at, updated_at = now()`,
        [cursorKey, latest],
      );
      await client.query('COMMIT');
      this.logger.log(JSON.stringify({ event: 'sync.pull', table: tableName, count: rows.length }));
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  private async recordConflict(
    client: Queryable,
    tableName: string,
    incoming: Record<string, unknown>,
    current: SyncRow | null,
    reason: string,
    note?: Note,
  ): Promise<void> {
    const payload = note?.local ?? incoming;
    const remote = note ? note.remote : incoming;
    await client.query(
      `INSERT INTO sync_conflicts (organization_id, table_name, record_id, local_payload, remote_payload, reason)
       VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6)`,
      [
        (note?.organizationId ?? (incoming.organization_id as string | undefined) ?? null),
        tableName,
        note?.id ?? incoming.id,
        payload ? JSON.stringify(payload) : null,
        remote ? JSON.stringify(remote) : null,
        reason,
      ],
    );
  }

  private async organizationIds(): Promise<string[]> {
    const configured = environment().SYNC_ORGANIZATION_ID;
    const found = await this.database.pool.query<{ id: string }>('SELECT id FROM organizations');
    const ids = found.rows.map((row) => row.id);
    if (configured && !ids.includes(configured)) ids.unshift(configured);
    return ids;
  }

  private async cursor(tableName: string): Promise<string> {
    const found = await this.database.pool.query<{ cursor_at: string }>(
      'SELECT cursor_at FROM sync_state WHERE table_name = $1',
      [tableName],
    );
    return iso(found.rows[0]?.cursor_at);
  }

  private async pendingCount(): Promise<number> {
    const found = await this.database.pool.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM sync_outbox WHERE status <> 'enviado'`,
    );
    return Number(found.rows[0]?.count ?? 0);
  }

  private async alerts(): Promise<SyncStatus['alerts']> {
    const found = await this.database.pool.query<{ reason: string; created_at: string }>(
      `SELECT reason, created_at
       FROM sync_conflicts
       WHERE reason ILIKE '%pagamento duplicado%' OR reason ILIKE '%saldo%'
       ORDER BY created_at DESC
       LIMIT 8`,
    );
    return found.rows.map((row) => ({
      kind: row.reason.toLowerCase().includes('saldo') ? 'stock' : 'payment',
      reason: row.reason,
      createdAt: iso(row.created_at),
    }));
  }

  private async lastSync(): Promise<string | null> {
    const found = await this.database.pool.query<{ cursor_at: string }>(
      `SELECT cursor_at FROM sync_state WHERE table_name = '_worker'`,
    );
    const value = found.rows[0]?.cursor_at;
    return value ? iso(value) : null;
  }

  async adoptCompany(input: { organizationSlug: string; email: string; password: string }): Promise<boolean> {
    const remote = this.remote;
    if (!remote || !databaseIsLocal()) return false;
    const email = input.email.trim().toLowerCase();
    const slug = companySlug(input.organizationSlug);
    const name = input.organizationSlug.trim().toLowerCase();
    let client: PoolClient | null = null;
    try {
      client = await remote.connect();
    } catch (error) {
      this.logger.warn(JSON.stringify({ event: 'sync.adopt', code: postgresCode(error) }));
      throw new HttpException(
        'A nuvem recusou a conexão. A conta não entrou neste computador.',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
    try {
      const found = await client.query<{ organization_id: string; password_hash: string }>(
        `SELECT o.id AS organization_id, u.password_hash
         FROM users u
         INNER JOIN organization_memberships m ON m.user_id = u.id
         INNER JOIN organizations o ON o.id = m.organization_id
         WHERE u.email = $1
           AND u.active
           AND u.deleted_at IS NULL
           AND m.active
           AND m.deleted_at IS NULL
           AND o.active
           AND o.deleted_at IS NULL
           AND (o.slug = $2 OR lower(o.name) = $3)
         LIMIT 1`,
        [email, slug, name],
      );
      const match = found.rows[0];
      if (!match || !(await verify(match.password_hash, input.password))) return false;
      await this.copyCompany(match.organization_id);
      if (environment().KOMMEX_PRINCIPAL) await this.claimBaseComputer();
      return true;
    } catch (error) {
      this.logger.warn(JSON.stringify({ event: 'sync.adopt', code: postgresCode(error) }));
      return false;
    } finally {
      client.release();
    }
  }

  private async copyCompany(organizationId: string): Promise<void> {
    const remote = this.remote;
    if (!remote) return;
    const tables = [
      { name: 'organizations', sql: 'SELECT to_jsonb(t) AS row FROM organizations t WHERE t.id = $1' },
      { name: 'branches', sql: 'SELECT to_jsonb(t) AS row FROM branches t WHERE t.organization_id = $1' },
      {
        name: 'organization_roles',
        sql: 'SELECT to_jsonb(t) AS row FROM organization_roles t WHERE t.organization_id = $1',
      },
      {
        name: 'users',
        sql: `SELECT to_jsonb(t) AS row FROM users t
              WHERE t.id IN (SELECT user_id FROM organization_memberships WHERE organization_id = $1)`,
      },
      {
        name: 'organization_memberships',
        sql: 'SELECT to_jsonb(t) AS row FROM organization_memberships t WHERE t.organization_id = $1',
      },
    ];
    const remoteClient = await remote.connect();
    let local: { query: (text: string, params?: unknown[]) => Promise<unknown>; release: () => void } | null = null;
    try {
      const batches: Array<{ name: string; rows: Array<Record<string, unknown>> }> = [];
      for (const table of tables) {
        const found = await remoteClient.query<{ row: Record<string, unknown> }>(table.sql, [organizationId]);
        batches.push({ name: table.name, rows: found.rows.map((entry) => entry.row) });
      }
      local = await this.database.pool.connect();
      await local.query('BEGIN');
      await local.query(`SELECT set_config('kommex.sync_apply', '1', true)`);
      for (const batch of batches) {
        for (const row of batch.rows) {
          await local.query('SELECT kommex_upsert_row($1, $2::jsonb, $3)', [batch.name, JSON.stringify(row), 'INSERT']);
        }
      }
      await local.query('COMMIT');
    } catch (error) {
      await local?.query('ROLLBACK');
      throw error;
    } finally {
      remoteClient.release();
      local?.release();
    }
  }

  private async claimBaseComputer(): Promise<void> {
    try {
      const open = await this.database.pool.query<{ id: string }>(
        `SELECT id FROM organizations
         WHERE active AND deleted_at IS NULL AND base_computer_id IS NULL
         ORDER BY created_at
         LIMIT 1`,
      );
      const organizationId = open.rows[0]?.id;
      if (!organizationId) return;
      const machine = await thisMachine();
      const name = machine.suggestedName.trim().slice(0, 40);
      if (name.length < 2) return;
      await this.database.pool.query(
        `UPDATE organizations
         SET base_computer_id = $2,
             base_computer_name = $3,
             base_computer_at = now(),
             updated_at = now(),
             version = version + 1
         WHERE id = $1 AND base_computer_id IS NULL`,
        [organizationId, machine.machineId, name],
      );
    } catch (error) {
      this.logger.warn(
        `O computador principal não foi registrado: ${error instanceof Error ? error.message : 'erro'}`,
      );
    }
  }

  private async touchWorker(): Promise<void> {
    await this.database.pool.query(
      `INSERT INTO sync_state (table_name, cursor_at, updated_at)
       VALUES ('_worker', now(), now())
       ON CONFLICT (table_name) DO UPDATE SET cursor_at = now(), updated_at = now()`,
    );
  }

  private startRelay(): void {
    const seconds = environment().SYNC_INTERVAL_SECONDS;
    this.timer = setInterval(() => {
      void this.deliverToPrincipal();
    }, seconds * 1000);
    this.timer.unref?.();
    void this.deliverToPrincipal();
  }

  private async deliverToPrincipal(): Promise<void> {
    if (this.running || this.gate.maintenance) return;
    this.running = true;
    try {
      const base = await this.principalBase();
      if (!base) {
        this.relayOnline = false;
        this.lastError = 'O computador principal não respondeu.';
        return;
      }
      await this.pushToPrincipal(base);
      await this.pullFromPrincipal(base);
    } catch (error) {
      this.relayOnline = false;
      this.principalUrl = null;
      this.lastError = 'O computador principal não respondeu.';
      this.logger.warn(
        JSON.stringify({
          event: 'sync.relay',
          message: error instanceof Error ? error.message.slice(0, 180) : 'falha',
        }),
      );
    } finally {
      this.running = false;
    }
  }

  private async principalBase(): Promise<string | null> {
    if (this.principalUrl && Date.now() - this.principalSeenAt < 30_000) return this.principalUrl;
    const peer = await this.lan.findPrincipal();
    if (!peer) {
      this.principalUrl = null;
      return null;
    }
    this.principalUrl = peer.url.replace(/\/+$/, '');
    this.principalSeenAt = Date.now();
    return this.principalUrl;
  }

  private async pushToPrincipal(baseUrl: string): Promise<void> {
    const pending = await this.database.pool.query<{
      id: string;
      organization_id: string | null;
      table_name: string;
      operation: string;
      payload: Record<string, unknown>;
    }>(
      `SELECT id, organization_id, table_name, operation, payload
       FROM sync_outbox
       WHERE status <> 'enviado' AND next_attempt_at <= now()
       ORDER BY created_at
       LIMIT 50`,
    );
    const rows = pending.rows.filter((row) => syncTable(row.table_name) && row.payload && typeof row.payload === 'object');
    if (!rows.length) return;
    const response = await this.postRelay(`${baseUrl}/api/sync/relay/inbox`, JSON.stringify({ rows }));
    if (!response) return;
    const result = (await response.json()) as Partial<RelayBatch>;
    const accepted = uuidList(result.accepted);
    const skipped = uuidList(result.skipped);
    const waiting = uuidList(result.waiting);
    if (accepted.length) await this.markSent(accepted);
    if (skipped.length) await this.markConflict(skipped);
    if (waiting.length) await this.markFailed(waiting, 'O computador principal ainda não aplicou este registro.');
  }

  private async pullFromPrincipal(baseUrl: string): Promise<void> {
    const organizations = await this.organizationIds();
    for (const organizationId of organizations) {
      for (const table of SYNC_TABLES) {
        const since = await this.cursor(`relay:${table.name}`);
        const response = await this.postRelay(
          `${baseUrl}/api/sync/relay/feed`,
          JSON.stringify({ organizationId, table: table.name, since }),
        );
        if (!response) return;
        const payload = (await response.json()) as { rows?: Array<SyncRow & Record<string, unknown>> };
        const rows = Array.isArray(payload.rows) ? payload.rows : [];
        if (rows.length) await this.applyPulled(table.kind, table.name, rows, `relay:${table.name}`);
      }
    }
  }

  private async postRelay(url: string, body: string): Promise<Response | null> {
    const stamp = String(Date.now());
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'X-Kommex-Stamp': stamp,
          'X-Kommex-Sign': signRelay(environment().APP_SECRETS_KEY, stamp, body),
        },
        body,
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) {
        this.relayOnline = false;
        this.principalUrl = null;
        this.lastError = 'O computador principal não respondeu.';
        return null;
      }
      this.relayOnline = true;
      this.lastError = null;
      return response;
    } catch {
      this.relayOnline = false;
      this.principalUrl = null;
      this.lastError = 'O computador principal não respondeu.';
      return null;
    }
  }

  private async markSent(ids: string[]): Promise<void> {
    const client = await this.database.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT set_config('kommex.sync_apply', '1', true)`);
      await client.query(`UPDATE sync_outbox SET status = 'enviado', last_error = NULL WHERE id = ANY($1::uuid[])`, [ids]);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  private async markConflict(ids: string[]): Promise<void> {
    await this.database.pool.query(
      `UPDATE sync_outbox
       SET status = 'erro', attempts = 8, last_error = 'Conflito registrado para o proprietário.'
       WHERE id = ANY($1::uuid[])`,
      [ids],
    );
  }

  private async markFailed(ids: string[], message: string): Promise<void> {
    await this.database.pool.query(
      `UPDATE sync_outbox
       SET attempts = attempts + 1,
           last_error = $2,
           status = CASE WHEN attempts + 1 >= 8 THEN 'erro' ELSE 'pendente' END,
           next_attempt_at = now() + make_interval(secs => LEAST(900, power(2, attempts + 1))::int)
       WHERE id = ANY($1::uuid[])`,
      [ids, message.slice(0, 500)],
    );
  }
}

function companySlug(value: string): string {
  const normalized = value.normalize('NFD').replace(/\p{M}/gu, '');
  const slug = normalized
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/g, '');
  return slug || 'empresa';
}

function databaseIsLocal(): boolean {
  try {
    const host = new URL(environment().DATABASE_URL).hostname.replace(/^\[|\]$/g, '').toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '::1';
  } catch {
    return false;
  }
}

function sinceStamp(value: string): string {
  const parsed = Date.parse(value);
  if (Number.isNaN(parsed)) return '1970-01-01T00:00:00.000Z';
  return new Date(parsed).toISOString();
}

function uuidList(values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  return values.filter(
    (value): value is string =>
      typeof value === 'string' &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value),
  );
}
