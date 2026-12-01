import { createWriteStream } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { randomUUID } from 'node:crypto';

import { authenticatedBackendRequest } from '@/lib/server/backend';

export async function POST(request: Request): Promise<Response> {
  const body = request.body;
  if (!body) return Response.json({ message: 'Arquivo vazio.' }, { status: 400 });
  const path = join(tmpdir(), `kommex-import-${randomUUID()}.backup`);
  await pipeline(Readable.fromWeb(body as never), createWriteStream(path));
  const upstream = await authenticatedBackendRequest('/api/v1/backup/store/inspect', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path }),
  });
  const payload = (await upstream.json()) as Record<string, unknown>;
  return Response.json({ ...payload, path }, { status: upstream.status });
}
