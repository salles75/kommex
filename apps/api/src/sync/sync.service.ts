import { HttpException, HttpStatus, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

import type { CompanySnapshot } from '../backup/backup.service';
import { BackupService } from '../backup/backup.service';
import { environment } from '../config/environment';
import { DatabaseService } from '../database/database.service';
import { replaceCompany } from './company-import';
import { CloudSyncService } from './cloud/cloud-sync.service';
import { LanDirectory, type LanPeer } from './lan-directory';

interface SyncLink {
  url: string;
  token: string;
}

interface LoginBody {
  organizationSlug: string;
  email: string;
  password: string;
}

@Injectable()
export class SyncService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SyncService.name);
  private link: SyncLink | null = null;
  private timer: NodeJS.Timeout | null = null;
  private chain: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly database: DatabaseService,
    private readonly backups: BackupService,
    private readonly lan: LanDirectory,
    private readonly cloud: CloudSyncService,
  ) {}

  async onModuleInit(): Promise<void> {
    const env = environment();
    if (env.SYNC_DATABASE_URL || env.KOMMEX_PRINCIPAL === false) {
      this.logger.log(
        env.KOMMEX_PRINCIPAL === false
          ? 'Este computador guarda a fila e envia ao computador principal. A cópia pela rede local fica parada.'
          : 'A réplica na nuvem está ligada. A cópia pela rede local fica parada.',
      );
      return;
    }
    this.link = await readLink();
    this.timer = setInterval(() => {
      void this.pull().catch((error: unknown) => {
        this.logger.warn(
          `A atualização da empresa não concluiu: ${error instanceof Error ? error.message : 'erro'}`,
        );
      });
    }, 20000);
    this.timer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async companyExistsOnLan(name: string, waitMs = 900): Promise<boolean> {
    const peers = await this.lan.find(name, waitMs);
    return peers.some((peer) => peer.hasUsers);
  }

  async adoptCloud(input: LoginBody): Promise<boolean> {
    if (!environment().SYNC_DATABASE_URL) return false;
    return this.cloud.adoptCompany(input);
  }

  async adopt(input: LoginBody): Promise<boolean> {
    const peers = (await this.lan.find(input.organizationSlug)).filter((peer) => peer.hasUsers);
    const source = environment().KOMMEX_PRINCIPAL === false ? peers.filter((peer) => peer.principal) : peers;
    for (const peer of source) {
      const copied = await this.copy(peer, input);
      if (!copied) continue;
      await this.exclusive(() => this.apply(copied.snapshot));
      if (environment().KOMMEX_PRINCIPAL !== false) {
        await this.save({ url: peer.url, token: copied.accessToken });
      }
      return true;
    }
    return false;
  }

  async remember(input: LoginBody): Promise<void> {
    try {
      const current = this.link;
      if (!current) return;
      const token = await this.token(current.url, input);
      if (!token) return;
      await this.save({ url: current.url, token });
    } catch (error) {
      this.logger.warn(
        `A ligação com a empresa não foi atualizada: ${error instanceof Error ? error.message : 'erro'}`,
      );
    }
  }

  async forward(request: { method: string; url: string; body: unknown }): Promise<unknown> {
    const link = this.link;
    if (!link) throw new HttpException('Este computador ainda não entrou na empresa.', HttpStatus.CONFLICT);
    const path = request.url.split('?')[0]?.replace(/^\/api\/v1\/?/, '') ?? '';
    const search = request.url.includes('?') ? request.url.slice(request.url.indexOf('?')) : '';
    let response: Response;
    try {
      response = await fetch(`${link.url}/api/peer/${path}${search}`, {
        method: request.method,
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${link.token}`,
          'Content-Type': 'application/json',
        },
        body: request.body == null ? undefined : JSON.stringify(request.body),
      });
    } catch {
      throw new HttpException(
        'Não foi possível falar com o computador da empresa.',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
    const text = await response.text();
    const payload = text ? parseJson(text) : null;
    if (!response.ok) {
      throw new HttpException(payload ?? { message: 'Não foi possível salvar na empresa.' }, response.status);
    }
    await this.pull();
    return payload;
  }

  hasPeer(): boolean {
    return Boolean(this.link);
  }

  private async pull(): Promise<void> {
    const link = this.link;
    if (!link) return;
    await this.exclusive(async () => {
      const response = await fetch(`${link.url}/api/sync/snapshot`, {
        headers: { Accept: 'application/json', Authorization: `Bearer ${link.token}` },
      });
      if (!response.ok) {
        if (response.status === 401 || response.status === 403) this.link = null;
        return;
      }
      const snapshot = (await response.json()) as CompanySnapshot;
      await this.apply(snapshot);
    });
  }

  private async apply(snapshot: CompanySnapshot): Promise<void> {
    const client = await this.database.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('ALTER TABLE inventory_movements DISABLE TRIGGER USER');
      await client.query('ALTER TABLE audit_events DISABLE TRIGGER USER');
      await replaceCompany(client, snapshot);
      await client.query('ALTER TABLE inventory_movements ENABLE TRIGGER USER');
      await client.query('ALTER TABLE audit_events ENABLE TRIGGER USER');
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  private async copy(
    peer: LanPeer,
    input: LoginBody,
  ): Promise<{ accessToken: string; snapshot: CompanySnapshot } | null> {
    try {
      const response = await fetch(`${peer.url}/api/sync/copy`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      });
      if (!response.ok) return null;
      const body = (await response.json()) as { accessToken?: string; snapshot?: CompanySnapshot };
      if (!body.accessToken || !body.snapshot?.organizationId || !body.snapshot.tables) return null;
      return { accessToken: body.accessToken, snapshot: body.snapshot };
    } catch {
      return null;
    }
  }

  private async token(url: string, input: LoginBody): Promise<string | null> {
    try {
      const response = await fetch(`${url}/api/sync/enter`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      });
      if (!response.ok) return null;
      const body = (await response.json()) as { accessToken?: string };
      return body.accessToken ?? null;
    } catch {
      return null;
    }
  }

  private async save(link: SyncLink): Promise<void> {
    this.link = link;
    const path = environment().KOMMEX_SYNC_FILE;
    if (!path) return;
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, JSON.stringify(link), { encoding: 'utf8', mode: 0o600 });
  }

  private exclusive<T>(work: () => Promise<T>): Promise<T> {
    const run = this.chain.then(work, work);
    this.chain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  snapshot(principal: Parameters<BackupService['snapshot']>[0]): Promise<CompanySnapshot> {
    return this.backups.snapshot(principal);
  }
}

async function readLink(): Promise<SyncLink | null> {
  const path = environment().KOMMEX_SYNC_FILE;
  if (!path) return null;
  try {
    const body = JSON.parse(await readFile(path, 'utf8')) as Partial<SyncLink>;
    if (typeof body.url !== 'string' || typeof body.token !== 'string') return null;
    if (!body.url.startsWith('http://')) return null;
    return { url: body.url, token: body.token };
  } catch {
    return null;
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}
