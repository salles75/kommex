import 'server-only';

import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { appendFile, mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { PanelError, query } from './core';
import { database, isUniqueViolation } from './db';
import { isUuid } from './functions';

export type ReleaseRow = {
  id: string;
  version: string;
  notes: string;
  file_name: string;
  size_bytes: string;
  sha256: string;
  storage_key: string;
  published: boolean;
  published_at: string | null;
  created_at: string;
};

const ALLOWED_EXTENSIONS = ['.exe', '.msi', '.zip', '.deb', '.rpm', '.appimage', '.gz', '.sh'];
const VERSION_PATTERN = /^[0-9A-Za-z][0-9A-Za-z.+-]{0,39}$/;
const UPLOAD_TTL_MS = 24 * 60 * 60 * 1000;

export function releasesDirectory(): string {
  const configured = process.env.PLATFORM_RELEASES_DIR?.trim();
  return configured ? path.resolve(configured) : path.resolve(process.cwd(), '.data/releases');
}

function uploadsDirectory(): string {
  return path.join(releasesDirectory(), '.uploads');
}

export function maxReleaseBytes(): number {
  const mb = Number.parseInt(process.env.PLATFORM_RELEASE_MAX_MB ?? '', 10);
  return (Number.isFinite(mb) && mb > 0 ? mb : 2048) * 1024 * 1024;
}

/** Abaixo de 1 MB para passar pelo limite padrão de corpo do nginx. */
export function uploadChunkBytes(): number {
  const kb = Number.parseInt(process.env.PLATFORM_UPLOAD_CHUNK_KB ?? '', 10);
  return (Number.isFinite(kb) && kb >= 64 && kb <= 64 * 1024 ? kb : 768) * 1024;
}

export function safeFileName(name: string): string {
  const base = path.basename(name).normalize('NFD').replace(/\p{M}/gu, '');
  const cleaned = base.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(-120);
  return cleaned || 'kommex-instalador';
}

export function assertInstallerName(name: string): void {
  const lower = name.toLowerCase();
  if (!ALLOWED_EXTENSIONS.some((extension) => lower.endsWith(extension))) {
    throw new PanelError(`Envie um instalador ${ALLOWED_EXTENSIONS.join(', ')}.`);
  }
}

export function assertVersion(version: string): void {
  if (!VERSION_PATTERN.test(version)) {
    throw new PanelError('Informe a versão com números, letras, ponto ou hífen, como 1.4.0.');
  }
}

type UploadMeta = { fileName: string; size: number; createdAt: number };

function uploadPaths(uploadId: string): { data: string; meta: string } {
  if (!isUuid(uploadId)) throw new PanelError('Envio inválido.');
  return {
    data: path.join(uploadsDirectory(), `${uploadId}.part`),
    meta: path.join(uploadsDirectory(), `${uploadId}.json`),
  };
}

async function readMeta(uploadId: string): Promise<UploadMeta> {
  const { meta } = uploadPaths(uploadId);
  try {
    const parsed = JSON.parse(await readFile(meta, 'utf8')) as UploadMeta;
    if (Date.now() - parsed.createdAt > UPLOAD_TTL_MS) throw new PanelError('O envio expirou. Comece de novo.');
    return parsed;
  } catch (error) {
    if (error instanceof PanelError) throw error;
    throw new PanelError('Envio não encontrado. Comece de novo.');
  }
}

async function receivedBytes(uploadId: string): Promise<number> {
  try {
    return (await stat(uploadPaths(uploadId).data)).size;
  } catch {
    return 0;
  }
}

async function purgeStaleUploads(): Promise<void> {
  const entries = await readdir(uploadsDirectory()).catch(() => []);
  await Promise.all(
    entries.map(async (entry) => {
      const full = path.join(uploadsDirectory(), entry);
      const info = await stat(full).catch(() => null);
      if (info && Date.now() - info.mtimeMs > UPLOAD_TTL_MS) await rm(full, { force: true });
    }),
  );
}

export async function startUpload(input: { fileName: string; size: number }): Promise<{
  uploadId: string;
  chunkBytes: number;
}> {
  assertInstallerName(input.fileName);
  if (!Number.isSafeInteger(input.size) || input.size <= 0) throw new PanelError('Arquivo vazio.');
  if (input.size > maxReleaseBytes()) {
    throw new PanelError(`O arquivo passa do limite de ${Math.round(maxReleaseBytes() / 1024 / 1024)} MB.`);
  }
  await mkdir(uploadsDirectory(), { recursive: true });
  await purgeStaleUploads();
  const uploadId = randomUUID();
  const { data, meta } = uploadPaths(uploadId);
  await writeFile(data, Buffer.alloc(0));
  await writeFile(meta, JSON.stringify({ fileName: input.fileName, size: input.size, createdAt: Date.now() }));
  return { uploadId, chunkBytes: uploadChunkBytes() };
}

const appending = new Map<string, Promise<unknown>>();

/** Grava a parte só se ela começa onde o arquivo parou; repetir a mesma parte não duplica bytes. */
export async function appendChunk(uploadId: string, offset: number, chunk: Uint8Array): Promise<number> {
  const previous = appending.get(uploadId) ?? Promise.resolve();
  const run = previous.catch(() => undefined).then(() => writeChunk(uploadId, offset, chunk));
  appending.set(uploadId, run);
  try {
    return await run;
  } finally {
    if (appending.get(uploadId) === run) appending.delete(uploadId);
  }
}

async function writeChunk(uploadId: string, offset: number, chunk: Uint8Array): Promise<number> {
  const meta = await readMeta(uploadId);
  const current = await receivedBytes(uploadId);
  if (offset !== current) return current;
  if (chunk.byteLength === 0 || chunk.byteLength > uploadChunkBytes()) throw new PanelError('Parte do arquivo inválida.');
  if (current + chunk.byteLength > meta.size) throw new PanelError('O arquivo recebido passou do tamanho informado.');
  await appendFile(uploadPaths(uploadId).data, chunk);
  return current + chunk.byteLength;
}

async function sha256Of(file: string): Promise<string> {
  const digest = createHash('sha256');
  for await (const part of createReadStream(file)) digest.update(part as Buffer);
  return digest.digest('hex');
}

export async function finishUpload(input: { uploadId: string; version: string; notes: string }): Promise<string> {
  const version = input.version.trim();
  assertVersion(version);
  const notes = input.notes.trim();
  if (notes.length > 4000) throw new PanelError('As notas podem ter até 4000 caracteres.');
  const meta = await readMeta(input.uploadId);
  const received = await receivedBytes(input.uploadId);
  if (received !== meta.size) throw new PanelError('O arquivo não chegou inteiro. Envie de novo.');
  const { data, meta: metaFile } = uploadPaths(input.uploadId);
  const sha256 = await sha256Of(data);
  const id = randomUUID();
  const storageKey = `${id}-${safeFileName(meta.fileName)}`;
  await rename(data, path.join(releasesDirectory(), storageKey));
  await rm(metaFile, { force: true });
  try {
    await query(
      `INSERT INTO platform_releases (id, version, notes, file_name, size_bytes, sha256, storage_key)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [id, version, notes, safeFileName(meta.fileName), meta.size, sha256, storageKey],
    );
  } catch (error) {
    await rm(path.join(releasesDirectory(), storageKey), { force: true });
    if (isUniqueViolation(error)) throw new PanelError('Já existe uma versão com esse número.');
    throw error;
  }
  return id;
}

export async function cancelUpload(uploadId: string): Promise<void> {
  const { data, meta } = uploadPaths(uploadId);
  await rm(data, { force: true });
  await rm(meta, { force: true });
}

export async function listReleases(): Promise<ReleaseRow[]> {
  return query<ReleaseRow>(
    `SELECT id, version, notes, file_name, size_bytes::text, sha256, storage_key, published,
            published_at::text, created_at::text
     FROM platform_releases
     ORDER BY created_at DESC`,
  );
}

export async function publishedRelease(): Promise<ReleaseRow | null> {
  const rows = await query<ReleaseRow>(
    `SELECT id, version, notes, file_name, size_bytes::text, sha256, storage_key, published,
            published_at::text, created_at::text
     FROM platform_releases
     WHERE published
     LIMIT 1`,
  );
  return rows[0] ?? null;
}

export async function publishRelease(id: string): Promise<void> {
  if (!isUuid(id)) throw new PanelError('Versão inválida.');
  const release = (await listReleases()).find((row) => row.id === id);
  if (!release) throw new PanelError('Versão não encontrada.');
  if (!(await stat(releaseFilePath(release)).catch(() => null))) {
    throw new PanelError('O arquivo desta versão não está no servidor. Envie de novo.');
  }
  const client = await database().connect();
  try {
    await client.query('BEGIN');
    await client.query(`UPDATE platform_releases SET published = false WHERE published AND id <> $1`, [id]);
    await client.query(`UPDATE platform_releases SET published = true, published_at = now() WHERE id = $1`, [id]);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function unpublishRelease(): Promise<void> {
  await query(`UPDATE platform_releases SET published = false WHERE published`);
}

export async function deleteRelease(id: string): Promise<void> {
  if (!isUuid(id)) throw new PanelError('Versão inválida.');
  const rows = await query<{ storage_key: string; published: boolean }>(
    `SELECT storage_key, published FROM platform_releases WHERE id = $1`,
    [id],
  );
  const release = rows[0];
  if (!release) throw new PanelError('Versão não encontrada.');
  if (release.published) throw new PanelError('Tire a versão do ar antes de excluir.');
  await query(`DELETE FROM platform_releases WHERE id = $1 AND NOT published`, [id]);
  await rm(path.join(releasesDirectory(), release.storage_key), { force: true });
}

export function releaseFilePath(release: Pick<ReleaseRow, 'storage_key'>): string {
  const file = path.join(releasesDirectory(), path.basename(release.storage_key));
  if (path.dirname(file) !== releasesDirectory()) throw new PanelError('Arquivo inválido.');
  return file;
}

export function formatBytes(raw: string | number): string {
  const bytes = typeof raw === 'number' ? raw : Number.parseInt(raw, 10);
  if (!Number.isFinite(bytes) || bytes <= 0) return '—';
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(unit === 0 ? 0 : 1).replace('.', ',')} ${units[unit]}`;
}
