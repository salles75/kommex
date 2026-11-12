import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { copyFile, mkdir, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

const args = readArgs(process.argv.slice(2));
const version = args.version ?? '';
const notes = args.notes ?? '';
const tarFile = args.tar ?? '';
const releasesDir = path.resolve(args.releases ?? '/var/lib/kommex-releases');
const url = args.url ?? '';

if (!/^\d+(?:\.\d+){1,3}$/.test(version) || notes.length > 500 || !tarFile || !url) {
  console.error('Uso: node publish-release.mjs --version 0.2.0 --notes "texto" --tar pacote.tar --url http://127.0.0.1:3011/packages/kommex-0.2.0.tar');
  process.exit(1);
}
const parsed = new URL(url);
if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || parsed.username || parsed.password) {
  console.error('A URL do pacote precisa ser http ou https, sem senha.');
  process.exit(1);
}

await mkdir(releasesDir, { recursive: true });
const name = `kommex-${version}.tar`;
const destination = path.join(releasesDir, name);
await copyFile(tarFile, destination);
const sha256 = await hashFile(destination);
const manifest = {
  version,
  releasedAt: new Date().toISOString(),
  notes,
  sha256,
  url,
};
const temporary = path.join(releasesDir, 'manifest.json.tmp');
await writeFile(temporary, `${JSON.stringify(manifest, null, 2)}\n`);
await rename(temporary, path.join(releasesDir, 'manifest.json'));
console.log(`Versão ${version} publicada.`);

function readArgs(argv) {
  const result = {};
  for (let index = 0; index < argv.length; index += 1) {
    const key = argv[index];
    if (!key.startsWith('--')) continue;
    result[key.slice(2)] = argv[index + 1] ?? '';
    index += 1;
  }
  return result;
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
