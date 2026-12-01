import { spawn } from 'node:child_process';
import { createReadStream, existsSync } from 'node:fs';
import { copyFile, mkdir, readdir, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { homedir, setPriority } from 'node:os';
import { join } from 'node:path';
import { HttpStatus, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Pool } from 'pg';

import { domainProblem } from '../common/http';
import { environment } from '../config/environment';
import { AuditService } from '../audit/audit.service';
import { DatabaseService, poolConfig } from '../database/database.service';
import { auditEvents } from '../database/schema';
import { StoreGate, SyncClock } from '../database/store-gate';
import type { AuthenticatedUser } from '../identity/identity.module';
import { assertPermission } from '../identity/permissions';
import { thisMachine } from '../tenants/base-computer';
import { SYNC_TABLES } from '../sync/cloud/cloud-sync';
import { backupName, filesToDelete, lastDueAt, schemaRelation } from '../sync/cloud/rules';

const COUNT_TABLES = ['products', 'customers', 'sales_orders', 'sale_payments', 'inventory_movements', 'cash_sessions'] as const;

type Settings = {
  enabled: boolean;
  everyHours: number | null;
  dailyAt: string | null;
  onClose: boolean;
  directory: string;
  secondDirectory: string | null;
  keepCount: number;
  cloudUpload: boolean;
  staleDays: number;
  lowDiskMb: number;
};

type Stamp = {
  appVersion: string;
  schemaVersion: string;
  organizationId: string | null;
  deviceId: string | null;
  stampedAt: string | null;
};

export type BackupSummary = {
  enabled: boolean;
  lastBackupAt: string | null;
  lastBackupOk: boolean | null;
  nextBackupAt: string | null;
  stale: boolean;
  lowDisk: boolean;
  running: boolean;
  phase: string | null;
};

@Injectable()
export class StoreBackupService implements OnModuleInit {
  private readonly logger = new Logger(StoreBackupService.name);
  private busy = false;
  private phase: string | null = null;

  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
    private readonly gate: StoreGate,
    private readonly clock: SyncClock,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.recoverLock();
  }

  async summary(): Promise<BackupSummary | null> {
    const org = await this.database.pool.query<{ id: string }>('SELECT id FROM organizations LIMIT 1');
    const organizationId = org.rows[0]?.id;
    if (!organizationId) return null;
    const settings = await this.settings(organizationId);
    const last = await this.lastRun(organizationId);
    const free = await this.freeBytes(settings.directory);
    const next = this.nextAt(settings, last?.finished_at ?? null);
    const stale = this.isStale(settings, last?.finished_at ?? null, last?.status ?? null);
    return {
      enabled: settings.enabled,
      lastBackupAt: last?.finished_at ? new Date(last.finished_at).toISOString() : null,
      lastBackupOk: last ? last.status === 'success' : null,
      nextBackupAt: next?.toISOString() ?? null,
      stale,
      lowDisk: free != null && free < settings.lowDiskMb * 1024 * 1024,
      running: this.busy,
      phase: this.phase,
    };
  }

  async describe(principal: AuthenticatedUser) {
    assertPermission(principal, 'organization.write');
    const settings = await this.settings(principal.organizationId);
    const runs = await this.runs(principal.organizationId);
    return {
      settings,
      runs,
      summary: await this.summary(),
      owner: principal.role === 'OWNER',
    };
  }

  async save(principal: AuthenticatedUser, body: unknown): Promise<Settings> {
    assertPermission(principal, 'organization.write');
    const settings = readSettings(body, await this.settings(principal.organizationId));
    await mkdir(settings.directory, { recursive: true });
    if (settings.secondDirectory) await mkdir(settings.secondDirectory, { recursive: true });
    await this.database.pool.query(
      `INSERT INTO backup_settings (
         organization_id, enabled, every_hours, daily_at, on_close, directory, second_directory,
         keep_count, cloud_upload, stale_days, low_disk_mb, updated_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11, now())
       ON CONFLICT (organization_id) DO UPDATE SET
         enabled = EXCLUDED.enabled,
         every_hours = EXCLUDED.every_hours,
         daily_at = EXCLUDED.daily_at,
         on_close = EXCLUDED.on_close,
         directory = EXCLUDED.directory,
         second_directory = EXCLUDED.second_directory,
         keep_count = EXCLUDED.keep_count,
         cloud_upload = EXCLUDED.cloud_upload,
         stale_days = EXCLUDED.stale_days,
         low_disk_mb = EXCLUDED.low_disk_mb,
         updated_at = now()`,
      [
        principal.organizationId,
        settings.enabled,
        settings.everyHours,
        settings.dailyAt,
        settings.onClose,
        settings.directory,
        settings.secondDirectory,
        settings.keepCount,
        settings.cloudUpload,
        settings.staleDays,
        settings.lowDiskMb,
      ],
    );
    await this.auditRun(principal, 'backup.settings', { enabled: settings.enabled, directory: settings.directory });
    return settings;
  }

  async runNow(principal: AuthenticatedUser): Promise<{ ok: boolean; detail: string | null }> {
    assertPermission(principal, 'organization.write');
    const result = await this.dump(principal.organizationId, principal.userId);
    return { ok: result.ok, detail: result.detail };
  }

  async runIfDue(): Promise<void> {
    const org = await this.database.pool.query<{ id: string }>('SELECT id FROM organizations LIMIT 1');
    const organizationId = org.rows[0]?.id;
    if (!organizationId || this.busy || this.gate.maintenance) return;
    const settings = await this.settings(organizationId);
    if (!settings.enabled) return;
    const last = await this.lastRun(organizationId);
    if (!this.isDue(settings, last?.finished_at ?? null)) return;
    await this.dump(organizationId, null);
  }

  async close(principal: AuthenticatedUser, body: unknown): Promise<{ openSessions: number; done: boolean; detail: string | null }> {
    assertPermission(principal, 'organization.write');
    const confirm = Boolean(body && typeof body === 'object' && (body as { confirm?: unknown }).confirm === true);
    const open = await this.database.pool.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM cash_sessions WHERE organization_id = $1 AND status = 'OPEN'`,
      [principal.organizationId],
    );
    const openSessions = Number(open.rows[0]?.count ?? 0);
    if (!confirm) return { openSessions, done: false, detail: null };
    try {
      await this.clock.run();
    } catch (error) {
      this.logger.warn(error instanceof Error ? error.message : 'A sincronização final não concluiu.');
    }
    const settings = await this.settings(principal.organizationId);
    if (!settings.onClose && !settings.enabled) return { openSessions, done: true, detail: 'O backup ao fechar está desligado.' };
    const result = await this.dump(principal.organizationId, principal.userId);
    return { openSessions, done: true, detail: result.detail };
  }

  async inspect(principal: AuthenticatedUser, body: unknown) {
    this.assertOwner(principal);
    const path = await this.backupFile(readPath(body));
    const list = await this.tool('pg_restore', ['--list', path]);
    if (list.code !== 0) {
      throw domainProblem('BACKUP_INVALID', 'O arquivo não passou na leitura do backup.', HttpStatus.BAD_REQUEST);
    }
    const stamp = await this.readStamp(path);
    if (!stamp) {
      throw domainProblem('BACKUP_FOREIGN', 'Este arquivo não é um backup do Kommex.', HttpStatus.BAD_REQUEST);
    }
    const localSchema = await this.schemaVersion();
    const relation = schemaRelation(localSchema, stamp.schemaVersion);
    const machine = await thisMachine();
    const foreign = stamp.deviceId !== machine.machineId || stamp.organizationId !== principal.organizationId;
    const current = await this.counts(principal.organizationId);
    const incoming = await this.fileCounts(path);
    const company = stamp.organizationId
      ? await this.database.pool.query<{ name: string }>('SELECT name FROM organizations WHERE id = $1', [stamp.organizationId])
      : { rows: [] };
    return {
      path,
      stamp,
      schema: relation,
      blocked: relation === 'newer',
      foreign,
      companyName: company.rows[0]?.name ?? null,
      current,
      incoming,
    };
  }

  async restore(principal: AuthenticatedUser, body: unknown): Promise<{ ok: true }> {
    this.assertOwner(principal);
    const record = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
    if (record.confirmation !== 'RESTAURAR') {
      throw domainProblem('BACKUP_CONFIRM', 'Digite RESTAURAR para confirmar.', HttpStatus.BAD_REQUEST);
    }
    const inspected = await this.inspect(principal, body);
    if (inspected.blocked) {
      throw domainProblem('BACKUP_NEWER', 'Este backup é de uma versão mais nova. Atualize o Kommex antes de importar.', HttpStatus.CONFLICT);
    }
    const cloud = record.cloud === 'local' ? 'local' : 'merge';
    if (cloud === 'local' && record.localConfirmation !== 'ENVIAR') {
      throw domainProblem('BACKUP_CONFIRM', 'Digite ENVIAR para usar este computador como fonte da nuvem.', HttpStatus.BAD_REQUEST);
    }
    const adopt = record.adopt === 'consult' ? 'consult' : record.adopt === 'assume' ? 'assume' : null;
    if (inspected.foreign && !adopt) {
      throw domainProblem('BACKUP_ADOPT', 'Escolha assumir esta instalação ou somente consultar.', HttpStatus.BAD_REQUEST);
    }
    const settings = await this.settings(principal.organizationId);
    const safety = await this.writeDump(settings.directory, `kommex_antes_restore_${Date.now()}.backup`);
    const lockPath = join(settings.directory, 'restore.lock');
    await writeFile(lockPath, JSON.stringify({ safety }));
    await this.database.pool.query(
      `INSERT INTO sync_control (key, value, updated_at) VALUES ('pause', '1', now())
       ON CONFLICT (key) DO UPDATE SET value = '1', updated_at = now()`,
    );
    this.gate.maintenance = true;
    try {
      await this.database.disconnect();
      const restored = await this.tool('pg_restore', ['--clean', '--if-exists', '--no-owner', '--no-acl', inspected.path]);
      if (restored.code !== 0) throw new Error(restored.output || 'A restauração falhou.');
      await this.database.reconnect();
    } catch (error) {
      try {
        await this.tool('pg_restore', ['--clean', '--if-exists', '--no-owner', '--no-acl', safety]);
        await this.database.reconnect();
      } catch (rollback) {
        this.logger.error(rollback instanceof Error ? rollback.message : 'A volta do backup de segurança falhou.');
      }
      this.gate.maintenance = false;
      await rm(lockPath, { force: true });
      throw domainProblem(
        'BACKUP_RESTORE',
        'A importação falhou e o banco voltou para o backup de segurança.',
        HttpStatus.CONFLICT,
      );
    }
    await rm(lockPath, { force: true });
    await this.raiseSequences(principal.organizationId);
    if (adopt === 'consult') {
      await this.control('consult', '1');
      this.gate.consult = true;
    } else {
      await this.database.pool.query(`DELETE FROM sync_control WHERE key IN ('pause', 'consult')`);
      this.gate.consult = false;
      if (cloud === 'local') await this.publishLocal();
      await this.control('reconcile', cloud);
    }
    this.gate.maintenance = false;
    await this.auditRun(principal, 'backup.restored', {
      path: inspected.path,
      cloud: adopt === 'consult' ? 'consult' : cloud,
      schema: inspected.stamp.schemaVersion,
    });
    if (adopt !== 'consult') await this.clock.run().catch(() => undefined);
    return { ok: true };
  }

  async file(principal: AuthenticatedUser, runId: string): Promise<{ name: string; stream: ReturnType<typeof createReadStream> }> {
    assertPermission(principal, 'organization.write');
    const found = await this.database.pool.query<{ file_name: string; file_path: string }>(
      `SELECT file_name, file_path FROM backup_runs WHERE id = $1 AND organization_id = $2 AND status = 'success'`,
      [runId, principal.organizationId],
    );
    const row = found.rows[0];
    if (!row) throw domainProblem('BACKUP_MISSING', 'Backup não encontrado.', HttpStatus.NOT_FOUND);
    const path = await this.backupFile(row.file_path);
    return { name: row.file_name, stream: createReadStream(path) };
  }

  private async dump(organizationId: string, actorUserId: string | null): Promise<{ ok: boolean; detail: string | null }> {
    if (this.busy) return { ok: false, detail: 'Já existe um backup em andamento.' };
    this.busy = true;
    this.phase = 'Preparando';
    const settings = await this.settings(organizationId);
    let detail: string | null = null;
    let ok = false;
    try {
      await this.stamp(organizationId);
      await mkdir(settings.directory, { recursive: true });
      const target = join(settings.directory, backupName(new Date()));
      this.phase = 'Gravando';
      await this.writeDump(settings.directory, target.split(/[/\\]/).pop() ?? backupName(new Date()));
      this.phase = 'Verificando';
      const info = await stat(target);
      const listed = await this.tool('pg_restore', ['--list', target]);
      if (info.size <= 0 || listed.code !== 0) {
        await rm(target, { force: true });
        throw new Error('O backup gerado não passou na verificação.');
      }
      this.phase = 'Copiando';
      if (settings.secondDirectory) {
        try {
          await mkdir(settings.secondDirectory, { recursive: true });
          await copyFile(target, join(settings.secondDirectory, target.split(/[/\\]/).pop() ?? 'kommex.backup'));
          await this.rotate(settings.secondDirectory, settings.keepCount);
        } catch (error) {
          detail = error instanceof Error ? error.message : 'A cópia do segundo destino falhou.';
        }
      }
      if (settings.cloudUpload) {
        const uploaded = await this.upload(target);
        detail = [detail, uploaded].filter(Boolean).join(' ');
      }
      await this.rotate(settings.directory, settings.keepCount);
      await this.database.pool.query(
        `INSERT INTO backup_runs (organization_id, file_name, file_path, bytes, status, verified, detail, finished_at)
         VALUES ($1, $2, $3, $4, 'success', true, $5, now())`,
        [organizationId, target.split(/[/\\]/).pop(), target, info.size, detail],
      );
      ok = true;
      this.phase = 'Concluído';
      if (actorUserId) {
        await this.database.db.insert(auditEvents).values(
          this.audit.event({
            organizationId,
            actorUserId,
            action: 'backup.created',
            entityType: 'backup',
            payload: { file: target, bytes: info.size },
          }),
        );
      }
    } catch (error) {
      detail = error instanceof Error ? error.message : 'O backup falhou.';
      this.phase = 'Falhou';
      await this.database.pool.query(
        `INSERT INTO backup_runs (organization_id, file_name, file_path, bytes, status, verified, detail, finished_at)
         VALUES ($1, 'falha', '', 0, 'failed', false, $2, now())`,
        [organizationId, detail.slice(0, 500)],
      );
      this.logger.warn(detail);
    } finally {
      this.busy = false;
    }
    return { ok, detail };
  }

  private async writeDump(directory: string, name: string): Promise<string> {
    await mkdir(directory, { recursive: true });
    const target = join(directory, name);
    const dumped = await this.tool('pg_dump', ['-Fc', '--no-owner', '--no-acl', '-f', target]);
    if (dumped.code !== 0) {
      await rm(target, { force: true });
      throw new Error(dumped.output.includes('ENOENT') ? 'O pg_dump não está neste computador.' : 'Não foi possível gravar o backup.');
    }
    return target;
  }

  private async tool(name: 'pg_dump' | 'pg_restore', args: string[]): Promise<{ code: number; output: string }> {
    const bin = pgBinary(name);
    const env = pgEnv(environment().DATABASE_URL);
    return new Promise((resolve, reject) => {
      const child = spawn(bin, args, { env, windowsHide: true });
      if (child.pid) {
        try {
          setPriority(child.pid, 19);
        } catch {
          // A prioridade baixa é um cuidado. O backup segue se o sistema não aceitar.
        }
      }
      let output = '';
      child.stdout?.on('data', (chunk) => {
        output = `${output}${chunk}`.slice(-4000);
      });
      child.stderr?.on('data', (chunk) => {
        output = `${output}${chunk}`.slice(-4000);
      });
      child.on('error', (error) => {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
          resolve({ code: 1, output: 'ENOENT' });
          return;
        }
        reject(error);
      });
      child.on('close', (code) => resolve({ code: code ?? 1, output }));
    });
  }

  private async stamp(organizationId: string): Promise<void> {
    const machine = await thisMachine();
    const schemaVersion = await this.schemaVersion();
    await this.database.pool.query(
      `UPDATE installation_stamp
       SET app_version = $1, schema_version = $2, organization_id = $3, device_id = $4, stamped_at = now()
       WHERE id = 1`,
      [process.env.KOMMEX_VERSION?.trim() || '0.1.0', schemaVersion, organizationId, machine.machineId],
    );
  }

  private async schemaVersion(): Promise<string> {
    const found = await this.database.pool.query<{ name: string }>(
      'SELECT name FROM app_schema_migrations ORDER BY name DESC LIMIT 1',
    );
    return found.rows[0]?.name ?? '0001';
  }

  private async readStamp(path: string): Promise<Stamp | null> {
    const dumped = await this.tool('pg_restore', ['-a', '-t', 'installation_stamp', '-f', '-', path]);
    if (dumped.code !== 0) return null;
    const lines = dumped.output.split(/\r?\n/);
    const data = lines.find((line) => line && !line.startsWith('--') && !line.startsWith('COPY') && !line.startsWith('SET') && line !== '\\.');
    if (!data) return null;
    const columns = data.split('\t');
    if (columns.length < 7 || columns[1] !== 'kommex') return null;
    return {
      appVersion: columns[2] ?? '',
      schemaVersion: columns[3] ?? '',
      organizationId: columns[4] && columns[4] !== '\\N' ? columns[4] : null,
      deviceId: columns[5] && columns[5] !== '\\N' ? columns[5] : null,
      stampedAt: columns[6] && columns[6] !== '\\N' ? columns[6] : null,
    };
  }

  private async counts(organizationId: string): Promise<Record<string, number>> {
    const totals: Record<string, number> = {};
    for (const table of COUNT_TABLES) {
      const found = await this.database.pool.query<{ count: string }>(
        `SELECT count(*)::text AS count FROM ${table} WHERE organization_id = $1`,
        [organizationId],
      );
      totals[table] = Number(found.rows[0]?.count ?? 0);
    }
    return totals;
  }

  private async fileCounts(path: string): Promise<Record<string, number | null>> {
    const totals: Record<string, number | null> = {};
    for (const table of COUNT_TABLES) {
      const dumped = await this.tool('pg_restore', ['-a', '-t', table, '-f', '-', path]);
      if (dumped.code !== 0) {
        totals[table] = null;
        continue;
      }
      totals[table] = dumped.output.split(/\r?\n/).filter((line) => line && !line.startsWith('--') && !line.startsWith('COPY') && !line.startsWith('SET') && line !== '\\.').length;
    }
    return totals;
  }

  private async raiseSequences(organizationId: string): Promise<void> {
    await this.database.pool.query(
      `INSERT INTO sales_order_sequences (organization_id, device_id, last_number)
       SELECT organization_id, device_id, MAX((regexp_match(number, '([0-9]+)$'))[1]::int)
       FROM sales_orders
       WHERE organization_id = $1 AND device_id IS NOT NULL AND number ~ '[0-9]+$'
       GROUP BY organization_id, device_id
       ON CONFLICT (organization_id, device_id) DO UPDATE
       SET last_number = GREATEST(sales_order_sequences.last_number, EXCLUDED.last_number)`,
      [organizationId],
    );
    await this.database.pool.query(
      `INSERT INTO fiscal_number_sequences (organization_id, branch_id, kind, series, device_id, last_number)
       SELECT organization_id, branch_id, kind, series,
              COALESCE(device_id, '00000000-0000-0000-0000-000000000000'::uuid),
              MAX(number)
       FROM fiscal_documents
       WHERE organization_id = $1 AND branch_id IS NOT NULL AND number IS NOT NULL
       GROUP BY organization_id, branch_id, kind, series, COALESCE(device_id, '00000000-0000-0000-0000-000000000000'::uuid)
       ON CONFLICT (organization_id, branch_id, kind, series, device_id) DO UPDATE
       SET last_number = GREATEST(fiscal_number_sequences.last_number, EXCLUDED.last_number)`,
      [organizationId],
    );
    const url = environment().SYNC_DATABASE_URL;
    if (!url) return;
    const remote = new Pool(poolConfig(url));
    try {
      await remote.query(`SELECT set_config('app.organization_id', $1, false)`, [organizationId]);
      const sales = await remote.query<{ device_id: string; last_number: number }>(
        `SELECT device_id::text, MAX((regexp_match(number, '([0-9]+)$'))[1]::int) AS last_number
         FROM sales_orders
         WHERE organization_id = $1 AND device_id IS NOT NULL AND number ~ '[0-9]+$'
         GROUP BY device_id`,
        [organizationId],
      );
      for (const row of sales.rows) {
        await this.database.pool.query(
          `INSERT INTO sales_order_sequences (organization_id, device_id, last_number)
           VALUES ($1, $2, $3)
           ON CONFLICT (organization_id, device_id) DO UPDATE
           SET last_number = GREATEST(sales_order_sequences.last_number, EXCLUDED.last_number)`,
          [organizationId, row.device_id, row.last_number],
        );
      }
      const notes = await remote.query<{ branch_id: string; kind: string; series: string; device_id: string; last_number: number }>(
        `SELECT branch_id::text, kind, series,
                COALESCE(device_id, '00000000-0000-0000-0000-000000000000'::uuid)::text AS device_id,
                MAX(number) AS last_number
         FROM fiscal_documents
         WHERE organization_id = $1 AND branch_id IS NOT NULL AND number IS NOT NULL
         GROUP BY branch_id, kind, series, COALESCE(device_id, '00000000-0000-0000-0000-000000000000'::uuid)`,
        [organizationId],
      );
      for (const row of notes.rows) {
        await this.database.pool.query(
          `INSERT INTO fiscal_number_sequences (organization_id, branch_id, kind, series, device_id, last_number)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (organization_id, branch_id, kind, series, device_id) DO UPDATE
           SET last_number = GREATEST(fiscal_number_sequences.last_number, EXCLUDED.last_number)`,
          [organizationId, row.branch_id, row.kind, row.series, row.device_id, row.last_number],
        );
      }
    } catch (error) {
      this.logger.warn(error instanceof Error ? error.message : 'A numeração da nuvem não pôde ser lida.');
    } finally {
      await remote.end();
    }
  }

  private async publishLocal(): Promise<void> {
    for (const table of SYNC_TABLES) {
      await this.database.pool.query(`UPDATE ${table.name} SET updated_at = now()`);
    }
  }

  private async control(key: string, value: string): Promise<void> {
    await this.database.pool.query(
      `INSERT INTO sync_control (key, value, updated_at) VALUES ($1, $2, now())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
      [key, value],
    );
  }

  private async recoverLock(): Promise<void> {
    const lockPath = join(defaultBackupDir(), 'restore.lock');
    let raw: string;
    try {
      raw = await readFile(lockPath, 'utf8');
    } catch {
      return;
    }
    const safety = (JSON.parse(raw) as { safety?: string }).safety;
    if (!safety) return;
    this.gate.maintenance = true;
    try {
      await this.database.disconnect();
      await this.tool('pg_restore', ['--clean', '--if-exists', '--no-owner', '--no-acl', safety]);
    } catch (error) {
      this.logger.error(error instanceof Error ? error.message : 'A recuperação do backup de segurança falhou.');
    } finally {
      try {
        await this.database.reconnect();
      } catch (error) {
        this.logger.error(error instanceof Error ? error.message : 'O banco não voltou depois da recuperação.');
      }
      this.gate.maintenance = false;
      await rm(lockPath, { force: true });
    }
  }

  private async rotate(directory: string, keep: number): Promise<void> {
    const names = await readdir(directory).catch(() => []);
    for (const name of filesToDelete(names, keep)) {
      await rm(join(directory, name), { force: true });
    }
  }

  private async upload(path: string): Promise<string | null> {
    const url = environment().KOMMEX_BACKUP_UPLOAD_URL;
    if (!url) return 'O envio para a nuvem está sem destino e ficou só no disco.';
    const token = environment().KOMMEX_BACKUP_UPLOAD_TOKEN;
    const bytes = await readFile(path);
    const response = await fetch(url, {
      method: 'PUT',
      headers: {
        'content-type': 'application/octet-stream',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: bytes,
    });
    if (!response.ok) return 'O backup ficou no disco. O envio para a nuvem falhou.';
    return null;
  }

  private async settings(organizationId: string): Promise<Settings> {
    const found = await this.database.pool.query<{
      enabled: boolean;
      every_hours: number | null;
      daily_at: string | null;
      on_close: boolean;
      directory: string | null;
      second_directory: string | null;
      keep_count: number;
      cloud_upload: boolean;
      stale_days: number;
      low_disk_mb: number;
    }>('SELECT * FROM backup_settings WHERE organization_id = $1', [organizationId]);
    const row = found.rows[0];
    return {
      enabled: row?.enabled ?? true,
      everyHours: row?.every_hours ?? null,
      dailyAt: row?.daily_at ?? null,
      onClose: row?.on_close ?? true,
      directory: row?.directory || defaultBackupDir(),
      secondDirectory: row?.second_directory ?? null,
      keepCount: row?.keep_count ?? 14,
      cloudUpload: row?.cloud_upload ?? false,
      staleDays: row?.stale_days ?? 2,
      lowDiskMb: row?.low_disk_mb ?? 2048,
    };
  }

  private async runs(organizationId: string) {
    const found = await this.database.pool.query(
      `SELECT id, file_name, bytes, status, verified, detail, started_at, finished_at
       FROM backup_runs WHERE organization_id = $1 ORDER BY started_at DESC LIMIT 30`,
      [organizationId],
    );
    return found.rows;
  }

  private async lastRun(organizationId: string) {
    const found = await this.database.pool.query<{ status: string; finished_at: string | null }>(
      `SELECT status, finished_at FROM backup_runs
       WHERE organization_id = $1 AND status = 'success'
       ORDER BY finished_at DESC LIMIT 1`,
      [organizationId],
    );
    return found.rows[0] ?? null;
  }

  private isDue(settings: Settings, finishedAt: string | null): boolean {
    if (!finishedAt) return true;
    const finished = new Date(finishedAt).getTime();
    if (settings.everyHours && Date.now() - finished >= settings.everyHours * 60 * 60 * 1000) return true;
    if (settings.dailyAt) {
      const due = lastDueAt(settings.dailyAt, new Date());
      if (due && finished < due.getTime()) return true;
    }
    return false;
  }

  private isStale(settings: Settings, finishedAt: string | null, status: string | null): boolean {
    if (!settings.enabled) return false;
    if (!finishedAt || status !== 'success') return true;
    return Date.now() - new Date(finishedAt).getTime() > settings.staleDays * 24 * 60 * 60 * 1000;
  }

  private nextAt(settings: Settings, finishedAt: string | null): Date | null {
    const candidates: Date[] = [];
    if (settings.everyHours) {
      const base = finishedAt ? new Date(finishedAt) : new Date();
      candidates.push(new Date(base.getTime() + settings.everyHours * 60 * 60 * 1000));
    }
    if (settings.dailyAt) {
      const matched = /^(\d{2}):(\d{2})$/.exec(settings.dailyAt);
      if (matched) {
        const next = new Date();
        next.setHours(Number(matched[1]), Number(matched[2]), 0, 0);
        if (next.getTime() <= Date.now()) next.setDate(next.getDate() + 1);
        candidates.push(next);
      }
    }
    if (!candidates.length) return null;
    return candidates.sort((left, right) => left.getTime() - right.getTime())[0] ?? null;
  }

  private async freeBytes(directory: string): Promise<number | null> {
    try {
      const { statfs } = await import('node:fs/promises');
      const space = await statfs(directory);
      return Number(space.bavail) * Number(space.bsize);
    } catch {
      return null;
    }
  }

  private async backupFile(path: string): Promise<string> {
    const resolved = await realpath(path);
    if (!resolved.toLowerCase().endsWith('.backup')) {
      throw domainProblem('BACKUP_INVALID', 'Escolha um arquivo .backup do Kommex.', HttpStatus.BAD_REQUEST);
    }
    const info = await stat(resolved);
    if (!info.isFile() || info.size <= 0) {
      throw domainProblem('BACKUP_INVALID', 'O arquivo de backup está vazio.', HttpStatus.BAD_REQUEST);
    }
    return resolved;
  }

  private assertOwner(principal: AuthenticatedUser): void {
    if (principal.role !== 'OWNER') {
      throw domainProblem('BACKUP_OWNER', 'Só o proprietário importa um backup.', HttpStatus.FORBIDDEN);
    }
  }

  private async auditRun(principal: AuthenticatedUser, action: string, payload: Record<string, unknown>): Promise<void> {
    await this.database.db.insert(auditEvents).values(
      this.audit.event({
        organizationId: principal.organizationId,
        actorUserId: principal.userId,
        action,
        entityType: 'backup',
        payload,
      }),
    );
  }
}

function defaultBackupDir(): string {
  const configured = environment().KOMMEX_BACKUP_DIR;
  if (configured) return configured;
  if (process.env.PROGRAMDATA) return join(process.env.PROGRAMDATA, 'Kommex', 'backups');
  return join(homedir(), '.kommex', 'backups');
}

function pgBinary(name: 'pg_dump' | 'pg_restore'): string {
  const dir =
    environment().KOMMEX_PG_BIN ||
    (process.env.PROGRAMDATA ? join(process.env.PROGRAMDATA, 'Kommex', 'runtime', 'postgres', 'bin') : '');
  if (!dir) return name;
  const bundled = join(dir, process.platform === 'win32' ? `${name}.exe` : name);
  return existsSync(bundled) ? bundled : name;
}

function pgEnv(databaseUrl: string): NodeJS.ProcessEnv {
  const url = new URL(databaseUrl);
  return {
    ...process.env,
    PGHOST: url.hostname,
    PGPORT: url.port || '5432',
    PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password),
    PGDATABASE: decodeURIComponent(url.pathname.replace(/^\//, '')),
  };
}

function readPath(body: unknown): string {
  const path = body && typeof body === 'object' ? (body as { path?: unknown }).path : undefined;
  if (typeof path !== 'string' || !path.trim()) {
    throw domainProblem('BACKUP_INVALID', 'Informe o arquivo de backup.', HttpStatus.BAD_REQUEST);
  }
  return path.trim();
}

function readSettings(body: unknown, current: Settings): Settings {
  const record = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  const everyHours = record.everyHours == null || record.everyHours === '' ? null : Number(record.everyHours);
  const dailyAt = typeof record.dailyAt === 'string' && record.dailyAt.trim() ? record.dailyAt.trim() : null;
  const keepCount = Number(record.keepCount ?? current.keepCount);
  const staleDays = Number(record.staleDays ?? current.staleDays);
  const lowDiskMb = Number(record.lowDiskMb ?? current.lowDiskMb);
  const directory = typeof record.directory === 'string' && record.directory.trim() ? record.directory.trim() : current.directory;
  const second = typeof record.secondDirectory === 'string' ? record.secondDirectory.trim() : current.secondDirectory;
  if (everyHours != null && (!Number.isInteger(everyHours) || everyHours < 1 || everyHours > 168)) {
    throw domainProblem('BACKUP_SETTINGS', 'O intervalo fica entre 1 e 168 horas.', HttpStatus.BAD_REQUEST);
  }
  if (dailyAt && !/^\d{2}:\d{2}$/.test(dailyAt)) {
    throw domainProblem('BACKUP_SETTINGS', 'O horário do backup diário usa o formato 18:45.', HttpStatus.BAD_REQUEST);
  }
  if (!Number.isInteger(keepCount) || keepCount < 1 || keepCount > 365) {
    throw domainProblem('BACKUP_SETTINGS', 'A quantidade de backups fica entre 1 e 365.', HttpStatus.BAD_REQUEST);
  }
  if (!Number.isInteger(staleDays) || staleDays < 1 || staleDays > 90) {
    throw domainProblem('BACKUP_SETTINGS', 'O aviso de backup atrasado fica entre 1 e 90 dias.', HttpStatus.BAD_REQUEST);
  }
  if (!Number.isInteger(lowDiskMb) || lowDiskMb < 128) {
    throw domainProblem('BACKUP_SETTINGS', 'O aviso de disco usa pelo menos 128 MB.', HttpStatus.BAD_REQUEST);
  }
  return {
    enabled: record.enabled !== false,
    everyHours,
    dailyAt,
    onClose: record.onClose !== false,
    directory,
    secondDirectory: second || null,
    keepCount,
    cloudUpload: record.cloudUpload === true,
    staleDays,
    lowDiskMb,
  };
}
