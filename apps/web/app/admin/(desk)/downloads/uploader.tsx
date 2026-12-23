'use client';

import { IconCloudUpload, IconLoader2 } from '@tabler/icons-react';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Field, Input, Textarea } from '@/components/ui/fields';
import { InlineAlert } from '@/components/ui/feedback';

type Phase = 'idle' | 'sending' | 'checking' | 'done';

const ENDPOINT = '/admin/releases/upload';
const RETRIES = 4;

async function json<T>(response: Response): Promise<T> {
  const body = (await response.json().catch(() => ({}))) as T & { message?: string };
  if (!response.ok) throw new Error(body.message ?? 'O servidor recusou o envio.');
  return body;
}

function megabytes(bytes: number): string {
  const value = bytes / 1024 / 1024;
  return `${Number.isInteger(value) ? value : value.toFixed(1).replace('.', ',')} MB`;
}

export function Uploader({ maxBytes, accept }: { maxBytes: number; accept: string }): React.ReactNode {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [version, setVersion] = useState('');
  const [notes, setNotes] = useState('');
  const [phase, setPhase] = useState<Phase>('idle');
  const [sent, setSent] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const cancelled = useRef(false);
  const uploadId = useRef<string | null>(null);

  const busy = phase === 'sending' || phase === 'checking';
  const percent = file ? Math.min(100, Math.round((sent / file.size) * 100)) : 0;

  async function sendChunk(id: string, offset: number, chunk: Blob): Promise<number> {
    for (let attempt = 1; ; attempt += 1) {
      try {
        const response = await fetch(`${ENDPOINT}?id=${id}&offset=${offset}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/octet-stream' },
          body: chunk,
        });
        return (await json<{ received: number }>(response)).received;
      } catch (caught) {
        if (attempt >= RETRIES || cancelled.current) throw caught;
        await new Promise((resolve) => setTimeout(resolve, attempt * 1000));
      }
    }
  }

  async function upload(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!file) return;
    if (file.size > maxBytes) {
      setError(`O arquivo tem ${megabytes(file.size)} e o limite é ${megabytes(maxBytes)}.`);
      return;
    }
    setError(null);
    setSent(0);
    setPhase('sending');
    cancelled.current = false;
    try {
      const started = await json<{ uploadId: string; chunkBytes: number }>(
        await fetch(ENDPOINT, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'start', fileName: file.name, size: file.size }),
        }),
      );
      uploadId.current = started.uploadId;
      let offset = 0;
      while (offset < file.size) {
        if (cancelled.current) throw new Error('Envio cancelado.');
        const received = await sendChunk(started.uploadId, offset, file.slice(offset, offset + started.chunkBytes));
        if (received <= offset) throw new Error('O servidor não avançou o arquivo. Tente de novo.');
        offset = received;
        setSent(offset);
      }
      setPhase('checking');
      await json(
        await fetch(ENDPOINT, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'finish', uploadId: started.uploadId, version, notes }),
        }),
      );
      uploadId.current = null;
      setPhase('done');
      setFile(null);
      setVersion('');
      setNotes('');
      router.refresh();
    } catch (caught) {
      setPhase('idle');
      setError(caught instanceof Error ? caught.message : 'Não foi possível enviar o arquivo.');
      const pending = uploadId.current;
      uploadId.current = null;
      if (pending) {
        void fetch(ENDPOINT, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'cancel', uploadId: pending }),
        });
      }
    }
  }

  return (
    <form onSubmit={upload} className="grid gap-5 rounded-3xl border border-border bg-surface p-5 sm:p-7">
      <div>
        <h2 className="text-lg font-semibold tracking-tight">Enviar instalador</h2>
        <p className="mt-1 text-sm text-muted">
          O arquivo vai em partes pequenas e fica guardado no servidor do site. Limite de {megabytes(maxBytes)}.
        </p>
      </div>

      {error ? <InlineAlert>{error}</InlineAlert> : null}
      {phase === 'done' ? (
        <InlineAlert tone="success">Versão enviada. Publique na lista de versões quando quiser liberar em /download.</InlineAlert>
      ) : null}

      <label
        className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-border bg-surface-subtle px-5 py-8 text-center transition-colors hover:border-primary/40"
      >
        <IconCloudUpload className="size-8 text-[var(--admin-mint-ink)]" aria-hidden="true" />
        <span className="text-sm font-semibold">{file ? file.name : 'Escolher arquivo'}</span>
        <span className="text-xs text-muted">{file ? megabytes(file.size) : accept.replaceAll(',', ', ')}</span>
        <input
          type="file"
          accept={accept}
          className="sr-only"
          disabled={busy}
          required
          onChange={(event) => {
            setFile(event.target.files?.[0] ?? null);
            setPhase('idle');
            setError(null);
          }}
        />
      </label>

      <div className="grid gap-5 sm:grid-cols-[12rem_minmax(0,1fr)]">
        <Field id="release-version" label="Versão" required hint="Como 1.4.0">
          <Input
            id="release-version"
            value={version}
            onChange={(event) => setVersion(event.target.value)}
            required
            maxLength={40}
            pattern="[0-9A-Za-z][0-9A-Za-z.+\-]{0,39}"
            disabled={busy}
          />
        </Field>
        <Field id="release-notes" label="Notas da versão" hint="Uma novidade por linha.">
          <Textarea
            id="release-notes"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            maxLength={4000}
            rows={3}
            disabled={busy}
          />
        </Field>
      </div>

      {busy ? (
        <div className="grid gap-2" aria-live="polite">
          <div className="flex justify-between text-sm">
            <span className="font-medium">{phase === 'checking' ? 'Conferindo o arquivo...' : 'Enviando...'}</span>
            <span className="tabular-nums text-muted">
              {percent}% · {file ? `${megabytes(sent)} de ${megabytes(file.size)}` : ''}
            </span>
          </div>
          <div
            className="h-2.5 overflow-hidden rounded-full bg-surface-subtle"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            aria-label="Progresso do envio"
          >
            <div className="admin-progress h-full rounded-full bg-primary" style={{ width: `${percent}%` }} />
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={busy || !file}>
          {busy ? <IconLoader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : null}
          {busy ? 'Enviando...' : 'Enviar'}
        </Button>
        {phase === 'sending' ? (
          <Button variant="secondary" onClick={() => (cancelled.current = true)}>
            Cancelar
          </Button>
        ) : null}
      </div>
    </form>
  );
}
