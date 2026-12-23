import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { Readable } from 'node:stream';

import { publishedRelease, releaseFilePath } from '@/lib/platform/releases';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(): Promise<Response> {
  const release = await publishedRelease().catch(() => null);
  if (!release) return new Response('Nenhuma versão publicada.', { status: 404 });
  const file = releaseFilePath(release);
  const info = await stat(file).catch(() => null);
  if (!info) return new Response('Arquivo indisponível.', { status: 404 });
  const body = Readable.toWeb(createReadStream(file)) as ReadableStream<Uint8Array>;
  return new Response(body, {
    headers: {
      'Content-Type': 'application/octet-stream',
      'Content-Length': String(info.size),
      'Content-Disposition': `attachment; filename="${release.file_name}"`,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Kommex-Version': release.version,
      'X-Kommex-Sha256': release.sha256,
    },
  });
}
