import { createHash, timingSafeEqual } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { copyFile, lstat, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import http from 'node:http';
import { spawn } from 'node:child_process';
import path from 'node:path';

const token = process.env.KOMMEX_UPDATER_TOKEN ?? '';
const port = Number(process.env.KOMMEX_UPDATER_PORT ?? 3011);
const root = path.resolve(process.env.KOMMEX_ROOT ?? '/opt/kommex');
const releasesDir = path.resolve(process.env.KOMMEX_RELEASES ?? '/var/lib/kommex-releases');
const workDir = path.resolve(process.env.KOMMEX_UPDATER_DIR ?? '/var/lib/kommex-updater');
const releaseUrlForApp =
  process.env.KOMMEX_RELEASE_URL_FOR_APP ?? `http://host.docker.internal:${port}/manifest`;
const updaterUrlForApp = process.env.KOMMEX_UPDATER_URL_FOR_APP ?? `http://host.docker.internal:${port}`;
const manifestPath = path.join(releasesDir, 'manifest.json');
const statePath = path.join(workDir, 'state.json');
const versionFile = path.join(workDir, 'version.yml');
const versionRecord = path.join(workDir, 'current-version.txt');
const packageBytes = 512 * 1024 * 1024;

if (token.length < 32 || /[\r\n]/.test(token) || !Number.isInteger(port) || port < 1 || port > 65535) {
  console.error('Atualizador sem token ou porta válida.');
  process.exit(1);
}

let applying = false;

const server = http.createServer((request, response) => {
  void handle(request, response).catch((error) => {
    console.error(`updater: ${error instanceof Error ? error.message : 'falha'}`);
    if (!response.headersSent) send(response, 500, { message: 'Falha no atualizador.' });
  });
});

await mkdir(releasesDir, { recursive: true });
await mkdir(workDir, { recursive: true });
server.listen(port, '0.0.0.0');

async function handle(request, response) {
  if (!trustedPeer(request) || !authorized(request)) {
    send(response, 404, { message: 'Não encontrado.' });
    return;
  }
  const url = new URL(request.url ?? '/', 'http://127.0.0.1');
  if (request.method === 'GET' && url.pathname === '/manifest') {
    await serveManifest(response);
    return;
  }
  if (request.method === 'GET' && url.pathname === '/status') {
    send(response, 200, await readState());
    return;
  }
  if (request.method === 'GET' && url.pathname.startsWith('/packages/')) {
    await servePackage(response, url.pathname.slice('/packages/'.length));
    return;
  }
  if (request.method === 'POST' && url.pathname === '/apply') {
    await startApply(request, response);
    return;
  }
  send(response, 404, { message: 'Não encontrado.' });
}

async function serveManifest(response) {
  try {
    const payload = await readFile(manifestPath);
    response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    response.end(payload);
  } catch {
    send(response, 404, { message: 'Nenhuma atualização publicada.' });
  }
}

async function servePackage(response, rawName) {
  const name = packageName(rawName);
  const file = name ? path.join(releasesDir, name) : '';
  try {
    if (!file || !(await lstat(file)).isFile()) throw new Error('missing');
  } catch {
    send(response, 404, { message: 'Não encontrado.' });
    return;
  }
  response.writeHead(200, { 'Content-Type': 'application/x-tar' });
  createReadStream(file).on('error', () => response.destroy()).pipe(response);
}

async function startApply(request, response) {
  if (applying) {
    send(response, 409, { message: 'A atualização já está em andamento.' });
    return;
  }
  const body = await readBody(request);
  let requested;
  try {
    requested = JSON.parse(body);
  } catch {
    send(response, 400, { message: 'Pedido inválido.' });
    return;
  }
  const manifest = await readManifest();
  if (
    !manifest ||
    requested?.version !== manifest.version ||
    requested?.url !== manifest.url ||
    requested?.sha256 !== manifest.sha256
  ) {
    send(response, 409, { message: 'Esta versão não é a que está publicada.' });
    return;
  }
  applying = true;
  try {
    await writeState({ state: 'running', message: 'Atualizando este Kommex.', targetVersion: manifest.version });
  } catch (error) {
    applying = false;
    throw error;
  }
  void runApply(manifest)
    .catch((error) => {
      console.error(`apply: ${error instanceof Error ? error.message : 'falha'}`);
    })
    .finally(() => {
      applying = false;
    });
  send(response, 202, { state: 'running', message: 'Atualizando este Kommex.', targetVersion: manifest.version });
}

async function runApply(manifest) {
  const previousVersion = await currentVersion();
  const incoming = path.join(workDir, 'incoming.tar');
  const staging = path.join(workDir, 'staging');
  const backup = path.join(workDir, 'previous.tar');
  let restarted = false;
  try {
    await obtainPackage(manifest.url, incoming);
    await verifyHash(incoming, manifest.sha256);
    await assertSafeTar(incoming);
    await run('tar', ['-C', root, '-cf', backup, '--exclude', 'node_modules', '--exclude', '.git', '.']);
    await rm(staging, { recursive: true, force: true });
    await mkdir(staging, { recursive: true });
    await run('tar', ['-xf', incoming, '-C', staging]);
    await replaceTree(staging, root);
    await stripMigrationCarriageReturns(root);
    await writeVersionFile(manifest.version);
    await run('docker', ['compose', '-f', composeFile(), '-f', versionFile, 'build'], { cwd: root });
    await run('docker', ['compose', '-f', composeFile(), '-f', versionFile, 'up', '-d'], { cwd: root });
    restarted = true;
    await waitHealthy();
    await writeFile(versionRecord, manifest.version);
    await writeState({
      state: 'succeeded',
      message: 'Atualização concluída.',
      targetVersion: manifest.version,
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'A atualização não foi concluída.';
    try {
      await restoreBackup(backup, staging, previousVersion, restarted);
    } catch (restoreError) {
      console.error(`restore: ${restoreError instanceof Error ? restoreError.message : 'falha'}`);
    }
    await writeState({ state: 'failed', message: reason, targetVersion: manifest.version });
  }
}

async function restoreBackup(backup, staging, previousVersion, restarted) {
  await rm(staging, { recursive: true, force: true });
  await mkdir(staging, { recursive: true });
  await run('tar', ['-xf', backup, '-C', staging]);
  await replaceTree(staging, root);
  await writeVersionFile(previousVersion);
  if (!restarted) return;
  await run('docker', ['compose', '-f', composeFile(), '-f', versionFile, 'up', '-d'], { cwd: root });
  await waitHealthy();
  await writeFile(versionRecord, previousVersion);
}

async function obtainPackage(url, destination) {
  const local = await localRelease(url);
  if (local) {
    await copyFile(local, destination);
    return;
  }
  let response;
  try {
    response = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(10 * 60_000) });
  } catch {
    throw new Error('Não foi possível baixar o pacote publicado.');
  }
  const finalUrl = new URL(response.url);
  if (!response.ok || !response.body || (finalUrl.protocol !== 'http:' && finalUrl.protocol !== 'https:')) {
    throw new Error('Não foi possível baixar o pacote publicado.');
  }
  let total = 0;
  const limiter = new Transform({
    transform(chunk, _encoding, callback) {
      total += chunk.length;
      if (total > packageBytes) callback(new Error('O pacote publicado passou do tamanho permitido.'));
      else callback(null, chunk);
    },
  });
  await pipeline(Readable.fromWeb(response.body), limiter, createWriteStream(destination));
}

async function localRelease(url) {
  let name;
  try {
    name = packageName(new URL(url).pathname.split('/').pop() ?? '');
  } catch {
    return null;
  }
  if (!name) return null;
  const file = path.join(releasesDir, name);
  try {
    const info = await lstat(file);
    return info.isFile() ? file : null;
  } catch {
    return null;
  }
}

async function verifyHash(file, expected) {
  const digest = await hashFile(file);
  const left = Buffer.from(digest, 'hex');
  const right = Buffer.from(expected, 'hex');
  if (left.length !== 32 || right.length !== 32 || !timingSafeEqual(left, right)) {
    throw new Error('O pacote publicado não confere.');
  }
}

function hashFile(file) {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    createReadStream(file)
      .on('error', reject)
      .on('data', (chunk) => hash.update(chunk))
      .on('end', () => resolve(hash.digest('hex')));
  });
}

async function assertSafeTar(file) {
  const listed = await run('tar', ['-tf', file]);
  for (const entry of listed.stdout.split('\n')) {
    const name = entry.trim().replace(/\\/g, '/').replace(/^\.\//, '');
    if (!name) continue;
    if (name.startsWith('/') || name.split('/').includes('..')) {
      throw new Error('O pacote publicado tem um caminho inválido.');
    }
  }
}

async function replaceTree(source, destination) {
  const files = await listFiles(source);
  const expected = new Set(files);
  for (const relative of files) {
    const from = inside(source, relative);
    const to = inside(destination, relative);
    await mkdir(path.dirname(to), { recursive: true });
    await copyFile(from, to);
  }
  await deleteExtra(destination, expected);
}

async function listFiles(directory, prefix = '') {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (kept(relative) || entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) files.push(...(await listFiles(path.join(directory, entry.name), relative)));
    else if (entry.isFile()) files.push(relative);
  }
  return files;
}

async function deleteExtra(directory, expected, prefix = '') {
  const entries = await readdir(directory, { withFileTypes: true });
  for (const entry of entries) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    const full = inside(directory, relative);
    if (kept(relative)) continue;
    const info = await lstat(full);
    if (info.isSymbolicLink()) {
      await rm(full, { force: true });
      continue;
    }
    if (info.isDirectory()) {
      await deleteExtra(directory, expected, relative);
      continue;
    }
    if (info.isFile() && !expected.has(relative)) await rm(full, { force: true });
  }
}

async function stripMigrationCarriageReturns(destination) {
  const directory = path.join(destination, 'apps', 'api', 'src', 'database', 'migrations');
  let entries = [];
  try {
    entries = await readdir(directory);
  } catch {
    return;
  }
  for (const name of entries) {
    if (!name.endsWith('.sql')) continue;
    const file = inside(directory, name);
    const content = await readFile(file);
    if (!content.includes(13)) continue;
    await writeFile(file, Buffer.from(content.filter((byte) => byte !== 13)));
  }
}

async function writeVersionFile(version) {
  if (!/^\d+(?:\.\d+){1,3}$/.test(version)) throw new Error('Versão publicada inválida.');
  const yaml = [
    'services:',
    '  api:',
    '    build:',
    '      args:',
    `        KOMMEX_VERSION: ${yamlQuote(version)}`,
    '    environment:',
    `      KOMMEX_VERSION: ${yamlQuote(version)}`,
    `      KOMMEX_RELEASE_URL: ${yamlQuote(releaseUrlForApp)}`,
    `      KOMMEX_UPDATER_URL: ${yamlQuote(updaterUrlForApp)}`,
    `      KOMMEX_UPDATER_TOKEN: ${yamlQuote(token)}`,
    '    extra_hosts:',
    '      - "host.docker.internal:host-gateway"',
    '',
  ].join('\n');
  const temporary = `${versionFile}.tmp`;
  await writeFile(temporary, yaml, { mode: 0o600 });
  await rename(temporary, versionFile);
}

async function waitHealthy() {
  const deadline = Date.now() + 8 * 60_000;
  while (Date.now() < deadline) {
    const listed = await run('docker', ['compose', '-f', composeFile(), '-f', versionFile, 'ps', '-q', 'api'], {
      cwd: root,
    });
    const container = listed.stdout.trim().split('\n')[0];
    if (container) {
      const inspected = await run('docker', [
        'inspect',
        '-f',
        '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}',
        container,
      ]);
      if (inspected.stdout.trim() === 'healthy') return;
    }
    await delay(5_000);
  }
  throw new Error('A nova versão não ficou saudável.');
}

async function currentVersion() {
  try {
    const value = (await readFile(versionRecord, 'utf8')).trim();
    return /^\d+(?:\.\d+){1,3}$/.test(value) ? value : '0.1.0';
  } catch {
    return '0.1.0';
  }
}

async function readManifest() {
  try {
    return JSON.parse(await readFile(manifestPath, 'utf8'));
  } catch {
    return null;
  }
}

async function readState() {
  try {
    const parsed = JSON.parse(await readFile(statePath, 'utf8'));
    if (parsed && (parsed.state === 'idle' || parsed.state === 'running' || parsed.state === 'failed' || parsed.state === 'succeeded')) {
      return {
        state: parsed.state,
        message: typeof parsed.message === 'string' ? parsed.message.slice(0, 500) : null,
        targetVersion: typeof parsed.targetVersion === 'string' ? parsed.targetVersion : null,
      };
    }
  } catch {
    // The first run has no state file yet.
  }
  return { state: 'idle', message: null, targetVersion: null };
}

async function writeState(state) {
  const temporary = `${statePath}.tmp`;
  await writeFile(temporary, JSON.stringify(state));
  await rename(temporary, statePath);
}

function composeFile() {
  return path.join(root, 'docker-compose.yml');
}

function kept(relative) {
  const parts = relative.split('/');
  if (parts[0] === '.git' || parts.includes('node_modules')) return true;
  return parts.length === 1 && (parts[0] === 'docker-compose.yml' || parts[0] === '.env');
}

function inside(directory, relative) {
  const full = path.resolve(directory, relative);
  const base = path.resolve(directory);
  if (full !== base && !full.startsWith(`${base}${path.sep}`)) {
    throw new Error('O pacote publicado tem um caminho inválido.');
  }
  return full;
}

function packageName(raw) {
  let name = raw;
  try {
    name = decodeURIComponent(raw);
  } catch {
    return null;
  }
  if (!/^[A-Za-z0-9._-]+\.tar$/.test(name)) return null;
  return name;
}

function yamlQuote(value) {
  return `"${String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

function trustedPeer(request) {
  const address = request.socket.remoteAddress ?? '';
  const ip = address.startsWith('::ffff:') ? address.slice(7) : address;
  if (ip === '127.0.0.1' || address === '::1') return true;
  const parts = ip.split('.').map((part) => Number(part));
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part))) return false;
  const [a, b] = parts;
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

function authorized(request) {
  const header = request.headers.authorization ?? '';
  if (!header.startsWith('Bearer ')) return false;
  const presented = Buffer.from(header.slice('Bearer '.length));
  const expected = Buffer.from(token);
  return presented.length === expected.length && timingSafeEqual(presented, expected);
}

function readBody(request) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    request.on('data', (chunk) => {
      total += chunk.length;
      if (total > 32_000) {
        reject(new Error('Pedido grande demais.'));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    request.on('error', reject);
  });
}

function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: options.cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout = tail(stdout + chunk.toString('utf8'));
    });
    child.stderr.on('data', (chunk) => {
      stderr = tail(stderr + chunk.toString('utf8'));
    });
    child.on('error', () => reject(new Error('Não foi possível executar a atualização.')));
    child.on('close', (code) => {
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error(publicFailure(stderr || stdout)));
    });
  });
}

function tail(value) {
  return value.length > 100_000 ? value.slice(-100_000) : value;
}

function publicFailure(value) {
  if (!/TOKEN|PASSWORD|SECRET|DATABASE_URL|api\.env/i.test(value)) {
    console.error(value.trim().split('\n').slice(-4).join('\n').slice(0, 500));
  }
  return 'A atualização não foi concluída.';
}

function send(response, status, payload) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(payload));
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
