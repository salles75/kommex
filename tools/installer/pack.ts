import { spawn } from 'node:child_process';
import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  closeSync,
  createReadStream,
  createWriteStream,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const MAGIC = Buffer.from('KOMMEX1', 'ascii');

function argument(name: string): string {
  const index = process.argv.indexOf(name);
  const value = index >= 0 ? process.argv[index + 1] : undefined;
  if (!value || value.startsWith('--')) throw new Error(`Informe ${name}.`);
  return value;
}

function tar(input: string, archive: string): Promise<void> {
  const executable = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe');
  return new Promise((resolve, reject) => {
    const child = spawn(executable, ['-czf', archive, '--options', 'gzip:compression-level=9', '-C', input, '.'], {
      windowsHide: true,
    });
    child.on('error', reject);
    child.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error('Não foi possível reunir o programa.'));
    });
  });
}

async function encrypt(archive: string, output: string, key: Buffer): Promise<void> {
  const iv = randomBytes(16);
  const cipher = createCipheriv('aes-256-cbc', key.subarray(0, 32), iv);
  const hmac = createHmac('sha256', key.subarray(32, 64));
  hmac.update(iv);
  const tap = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      hmac.update(chunk);
      callback(null, chunk);
    },
  });
  const destination = createWriteStream(output);
  destination.write(MAGIC);
  destination.write(iv);
  await pipeline(createReadStream(archive), cipher, tap, destination);
  const mac = hmac.digest();
  await new Promise<void>((resolve, reject) => {
    const append = createWriteStream(output, { flags: 'a' });
    append.on('error', reject);
    append.end(mac, () => resolve());
  });
}

function assertPayload(path: string, key: Buffer): void {
  const size = statSync(path).size;
  const fd = openSync(path, 'r');
  try {
    const prefix = Buffer.alloc(MAGIC.length + 32);
    readSync(fd, prefix, 0, prefix.length, 0);
    if (!prefix.subarray(0, MAGIC.length).equals(MAGIC)) {
      throw new Error('O pacote do Kommex não confere.');
    }
    const iv = prefix.subarray(MAGIC.length, MAGIC.length + 16);
    const firstBlock = prefix.subarray(MAGIC.length + 16, MAGIC.length + 32);
    const mac = Buffer.alloc(32);
    readSync(fd, mac, 0, mac.length, size - mac.length);
    const hmac = createHmac('sha256', key.subarray(32, 64));
    hmac.update(iv);
    const ciphertextLength = size - MAGIC.length - iv.length - mac.length;
    const chunk = Buffer.alloc(1024 * 1024);
    let offset = MAGIC.length + iv.length;
    let remaining = ciphertextLength;
    while (remaining > 0) {
      const count = readSync(fd, chunk, 0, Math.min(chunk.length, remaining), offset);
      if (count <= 0) throw new Error('O pacote do Kommex não confere.');
      hmac.update(chunk.subarray(0, count));
      offset += count;
      remaining -= count;
    }
    const expected = hmac.digest();
    if (expected.length !== mac.length || !timingSafeEqual(expected, mac)) {
      throw new Error('O pacote do Kommex não confere.');
    }
    const decipher = createDecipheriv('aes-256-cbc', key.subarray(0, 32), iv);
    decipher.setAutoPadding(false);
    const head = decipher.update(firstBlock);
    if (head[0] !== 0x1f || head[1] !== 0x8b) throw new Error('O pacote do Kommex não confere.');
  } finally {
    closeSync(fd);
  }
}

async function pack(input: string, output: string, keyPath: string): Promise<void> {
  const key = readFileSync(keyPath);
  if (key.length !== 64) throw new Error('A chave do instalador está incompleta.');
  const archive = `${output}.tar`;
  const partial = `${output}.partial`;
  try {
    await tar(input, archive);
    await encrypt(archive, partial, key);
    assertPayload(partial, key);
    rmSync(output, { force: true });
    renameSync(partial, output);
  } catch (error) {
    rmSync(partial, { force: true });
    throw error;
  } finally {
    rmSync(archive, { force: true });
  }
}

async function selfTest(): Promise<void> {
  const directory = mkdtempSync(join(tmpdir(), 'kommex-pack-'));
  try {
    const source = join(directory, 'source');
    const output = join(directory, 'payload.bin');
    const keyPath = join(directory, 'key.bin');
    writeFileSync(keyPath, randomBytes(64));
    mkdirSync(source);
    writeFileSync(join(source, 'marker.txt'), 'kommex');
    await pack(source, output, keyPath);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

if (process.argv[2] === '--self-test') await selfTest();
else await pack(argument('--input'), argument('--output'), argument('--key'));
