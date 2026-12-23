import { NextResponse } from 'next/server';

import { PanelError } from '@/lib/platform/core';
import { hasSystemSession, sameOrigin } from '@/lib/platform/guard';
import { appendChunk, cancelUpload, finishUpload, startUpload, uploadChunkBytes } from '@/lib/platform/releases';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function failure(error: unknown): NextResponse {
  if (error instanceof PanelError) return NextResponse.json({ message: error.message }, { status: 400 });
  return NextResponse.json({ message: 'Não foi possível receber o arquivo.' }, { status: 500 });
}

async function authorize(request: Request): Promise<NextResponse | null> {
  if (!sameOrigin(request)) return NextResponse.json({ message: 'Origem não permitida.' }, { status: 403 });
  if (!(await hasSystemSession())) return NextResponse.json({ message: 'Entre no painel de novo.' }, { status: 401 });
  return null;
}

export async function POST(request: Request): Promise<NextResponse> {
  const denied = await authorize(request);
  if (denied) return denied;
  try {
    const body = (await request.json()) as Record<string, unknown>;
    if (body.action === 'start') {
      const started = await startUpload({
        fileName: typeof body.fileName === 'string' ? body.fileName : '',
        size: typeof body.size === 'number' ? body.size : 0,
      });
      return NextResponse.json(started);
    }
    if (body.action === 'finish') {
      const id = await finishUpload({
        uploadId: typeof body.uploadId === 'string' ? body.uploadId : '',
        version: typeof body.version === 'string' ? body.version : '',
        notes: typeof body.notes === 'string' ? body.notes : '',
      });
      return NextResponse.json({ id });
    }
    if (body.action === 'cancel' && typeof body.uploadId === 'string') {
      await cancelUpload(body.uploadId);
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ message: 'Ação inválida.' }, { status: 400 });
  } catch (error) {
    return failure(error);
  }
}

export async function PUT(request: Request): Promise<NextResponse> {
  const denied = await authorize(request);
  if (denied) return denied;
  const url = new URL(request.url);
  const uploadId = url.searchParams.get('id') ?? '';
  const offset = Number.parseInt(url.searchParams.get('offset') ?? '', 10);
  if (!Number.isSafeInteger(offset) || offset < 0) {
    return NextResponse.json({ message: 'Posição inválida.' }, { status: 400 });
  }
  const declared = Number.parseInt(request.headers.get('content-length') ?? '0', 10);
  if (declared > uploadChunkBytes()) {
    return NextResponse.json({ message: 'Parte do arquivo grande demais.' }, { status: 413 });
  }
  try {
    const chunk = new Uint8Array(await request.arrayBuffer());
    if (chunk.byteLength > uploadChunkBytes()) {
      return NextResponse.json({ message: 'Parte do arquivo grande demais.' }, { status: 413 });
    }
    const received = await appendChunk(uploadId, offset, chunk);
    return NextResponse.json({ received });
  } catch (error) {
    return failure(error);
  }
}
