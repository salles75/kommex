import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { installationUpdateSchema, type InstallationUpdate, type ReleaseManifest } from '@kommex/contracts';
import { z } from 'zod';

import { domainProblem } from '../common/http';
import { environment } from '../config/environment';
import { parseReleaseManifest, versionIsNewer } from './release';

const MANIFEST_BYTES = 32_000;
const CACHE_MS = 30_000;
const updaterStatusSchema = z.object({
  state: z.enum(['idle', 'running', 'failed', 'succeeded']),
  message: z.string().max(500).nullable(),
  targetVersion: z.string().nullable(),
});

type UpdaterStatus = z.infer<typeof updaterStatusSchema>;

@Injectable()
export class SystemUpdateService {
  private readonly logger = new Logger(SystemUpdateService.name);
  private cached: { at: number; manifest: ReleaseManifest | null } | null = null;
  private lastUpdater: { at: number; status: UpdaterStatus } | null = null;
  private channelError: string | null = null;

  async status(): Promise<InstallationUpdate> {
    const manifest = await this.readManifest(false);
    const updater = await this.readUpdater();
    return this.view(manifest, updater);
  }

  async apply(): Promise<InstallationUpdate> {
    const config = environment();
    if (!config.KOMMEX_UPDATER_URL || !config.KOMMEX_UPDATER_TOKEN) {
      throw domainProblem(
        'UPDATER_MISSING',
        'Esta instalação não tem o atualizador.',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
    const manifest = await this.readManifest(true);
    const current = this.currentVersion();
    if (!manifest || !versionIsNewer(manifest.version, current)) {
      throw domainProblem(
        'UPDATE_NOT_AVAILABLE',
        'Este Kommex já está na versão lançada.',
        HttpStatus.CONFLICT,
      );
    }
    const updater = await this.readUpdater();
    if (updater?.state === 'running') {
      throw domainProblem(
        'UPDATE_IN_PROGRESS',
        'A atualização já está em andamento.',
        HttpStatus.CONFLICT,
      );
    }

    let response: Response;
    try {
      response = await fetch(new URL('/apply', config.KOMMEX_UPDATER_URL), {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.KOMMEX_UPDATER_TOKEN}`,
        },
        body: JSON.stringify({
          version: manifest.version,
          url: manifest.url,
          sha256: manifest.sha256,
        }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch (error) {
      this.logger.warn(`updater apply failed: ${error instanceof Error ? error.name : 'error'}`);
      throw domainProblem(
        'UPDATE_REJECTED',
        'Não foi possível falar com o atualizador desta instalação.',
        HttpStatus.BAD_GATEWAY,
      );
    }
    if (response.status === 409) {
      throw domainProblem(
        'UPDATE_IN_PROGRESS',
        'A atualização já está em andamento.',
        HttpStatus.CONFLICT,
      );
    }
    if (!response.ok) {
      throw domainProblem(
        'UPDATE_REJECTED',
        'O atualizador não aceitou esta versão.',
        HttpStatus.BAD_GATEWAY,
      );
    }
    this.lastUpdater = {
      at: Date.now(),
      status: { state: 'running', message: 'Atualizando este Kommex.', targetVersion: manifest.version },
    };
    return this.view(manifest, this.lastUpdater.status);
  }

  private currentVersion(): string {
    return environment().KOMMEX_VERSION ?? '0.1.0';
  }

  private view(manifest: ReleaseManifest | null, updater: UpdaterStatus | null): InstallationUpdate {
    const config = environment();
    const currentVersion = this.currentVersion();
    const updateAvailable = manifest != null && versionIsNewer(manifest.version, currentVersion);
    let state: InstallationUpdate['state'] = 'idle';
    let message: string | null = null;
    if (updater?.state === 'running') {
      state = 'running';
      message = updater.message ?? 'Atualizando este Kommex. O programa reinicia ao terminar.';
    } else if (updater?.state === 'failed') {
      state = 'failed';
      message = updater.message ?? 'A atualização não foi concluída.';
    } else if (updater?.state === 'succeeded' && updateAvailable) {
      state = 'failed';
      message = 'A atualização não ficou de pé. A versão instalada continua a anterior.';
    } else if (this.channelError) {
      message = this.channelError;
    }
    return installationUpdateSchema.parse({
      currentVersion,
      availableVersion: updateAvailable ? manifest.version : null,
      releasedAt: updateAvailable ? manifest.releasedAt : null,
      notes: updateAvailable ? manifest.notes : null,
      updateAvailable,
      canApply: Boolean(config.KOMMEX_UPDATER_URL && config.KOMMEX_UPDATER_TOKEN),
      state,
      message,
    });
  }

  private async readManifest(force: boolean): Promise<ReleaseManifest | null> {
    const url = environment().KOMMEX_RELEASE_URL;
    if (!url) return null;
    if (!force && this.cached && Date.now() - this.cached.at < CACHE_MS) return this.cached.manifest;
    try {
      const headers: Record<string, string> = { Accept: 'application/json' };
      const updater = environment();
      if (
        updater.KOMMEX_UPDATER_URL &&
        updater.KOMMEX_UPDATER_TOKEN &&
        sameOrigin(url, updater.KOMMEX_UPDATER_URL)
      ) {
        headers.Authorization = `Bearer ${updater.KOMMEX_UPDATER_TOKEN}`;
      }
      const response = await fetch(url, { headers, signal: AbortSignal.timeout(5_000) });
      if (response.status === 404) {
        this.channelError = null;
        this.cached = { at: Date.now(), manifest: null };
        return null;
      }
      if (!response.ok) throw new Error(`status ${response.status}`);
      const payload = await readBoundedJson(response, MANIFEST_BYTES);
      const manifest = parseReleaseManifest(payload);
      this.channelError = null;
      this.cached = { at: Date.now(), manifest };
      return manifest;
    } catch (error) {
      this.logger.warn(`release manifest unavailable: ${error instanceof Error ? error.name : 'error'}`);
      if (this.cached) return this.cached.manifest;
      this.channelError = 'Não foi possível consultar a versão lançada.';
      return null;
    }
  }

  private async readUpdater(): Promise<UpdaterStatus | null> {
    const config = environment();
    if (!config.KOMMEX_UPDATER_URL || !config.KOMMEX_UPDATER_TOKEN) return null;
    try {
      const response = await fetch(new URL('/status', config.KOMMEX_UPDATER_URL), {
        headers: { Accept: 'application/json', Authorization: `Bearer ${config.KOMMEX_UPDATER_TOKEN}` },
        signal: AbortSignal.timeout(5_000),
      });
      if (!response.ok) throw new Error(`status ${response.status}`);
      const status = updaterStatusSchema.parse(await readBoundedJson(response, MANIFEST_BYTES));
      this.lastUpdater = { at: Date.now(), status };
      return status;
    } catch (error) {
      this.logger.warn(`updater status unavailable: ${error instanceof Error ? error.name : 'error'}`);
      if (this.lastUpdater?.status.state === 'running' && Date.now() - this.lastUpdater.at < 10 * 60_000) {
        return this.lastUpdater.status;
      }
      return null;
    }
  }
}

function sameOrigin(left: string, right: string): boolean {
  return new URL(left).origin === new URL(right).origin;
}

async function readBoundedJson(response: Response, maxBytes: number): Promise<unknown> {
  const reader = response.body?.getReader();
  if (!reader) throw new Error('empty');
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const step = await reader.read();
    if (step.done) break;
    total += step.value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new Error('large');
    }
    chunks.push(step.value);
  }
  const text = new TextDecoder().decode(Buffer.concat(chunks));
  return JSON.parse(text) as unknown;
}
