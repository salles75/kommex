'use client';

import type { InstallationUpdate } from '@kommex/contracts';
import { IconRefresh, IconX } from '@tabler/icons-react';
import { useEffect, useId, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { apiFetch } from '@/lib/api';
import { describeFailure } from '@/lib/failure';

export function UpdateButton(): React.ReactNode {
  const panelId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const sawRunning = useRef(false);
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<InstallationUpdate | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);
  const [done, setDone] = useState(false);

  async function load() {
    try {
      const next = await apiFetch<InstallationUpdate>('system/update', undefined, { fresh: true });
      if (next.state === 'running') sawRunning.current = true;
      if (sawRunning.current && !next.updateAvailable && next.state === 'idle') setDone(true);
      setStatus(next);
      setFailure(null);
    } catch (error) {
      setFailure(describeFailure(error, 'Não foi possível consultar a atualização.'));
    }
  }

  const running = status?.state === 'running' || applying;

  useEffect(() => {
    if (!open) return;
    function close(event: MouseEvent): void {
      if (rootRef.current?.contains(event.target as Node)) return;
      setOpen(false);
    }
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  useEffect(() => {
    const started = window.setTimeout(() => {
      void load();
    }, 0);
    const timer = window.setInterval(() => {
      void load();
    }, open || running ? 5_000 : 60_000);
    return () => {
      window.clearTimeout(started);
      window.clearInterval(timer);
    };
  }, [open, running]);

  async function apply() {
    setApplying(true);
    setDone(false);
    try {
      const next = await apiFetch<InstallationUpdate>('system/update', { method: 'POST' });
      sawRunning.current = next.state === 'running';
      setStatus(next);
      setFailure(null);
    } catch (error) {
      setFailure(describeFailure(error, 'Não foi possível atualizar este Kommex.'));
    } finally {
      setApplying(false);
    }
  }

  const available = status?.updateAvailable === true;
  const label = available
    ? `Atualização disponível, versão ${status?.availableVersion ?? ''}`
    : 'Atualização';

  return (
    <div className="relative" ref={rootRef}>
      <button
        type="button"
        className="relative grid size-10 place-items-center rounded-xl text-muted hover:bg-surface-subtle hover:text-foreground"
        aria-label={label}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((current) => !current)}
      >
        <IconRefresh className="size-5" />
        {available ? <span className="absolute right-1.5 top-1.5 size-2.5 rounded-full bg-primary" /> : null}
      </button>
      {open ? (
        <div
          id={panelId}
          className="absolute right-0 z-40 mt-2 w-[min(22rem,calc(100vw-2rem))] rounded-xl border border-border bg-surface p-3 shadow-card"
        >
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="text-sm font-semibold">Atualização</p>
            <button
              type="button"
              className="grid size-8 place-items-center rounded-full text-muted hover:bg-surface-subtle"
              aria-label="Fechar atualização"
              onClick={() => setOpen(false)}
            >
              <IconX className="size-4" />
            </button>
          </div>
          {failure ? <p className="mb-2 text-sm text-danger">{failure}</p> : null}
          {status?.state === 'failed' && status.message ? (
            <p className="mb-2 text-sm text-danger">{status.message}</p>
          ) : null}
          {done ? <p className="mb-2 text-sm text-foreground">Atualização concluída.</p> : null}
          {available ? (
            <div className="space-y-2">
              <p className="text-sm text-foreground">
                Versão {status?.availableVersion} disponível. A instalada é {status?.currentVersion}.
              </p>
              {status?.notes ? <p className="text-sm text-muted">{status.notes}</p> : null}
              <p className="text-sm text-muted">
                Ao atualizar, este Kommex reinicia para todo mundo que usa esta instalação.
              </p>
              {status?.state === 'running' || applying ? (
                <p className="text-sm text-foreground">
                  {status?.message ?? 'Atualizando este Kommex. O programa reinicia ao terminar.'}
                </p>
              ) : (
                <Button type="button" disabled={status?.canApply === false} onClick={() => void apply()}>
                  Atualizar
                </Button>
              )}
              {status?.canApply === false ? (
                <p className="text-sm text-muted">Esta instalação não tem o atualizador.</p>
              ) : null}
            </div>
          ) : (
            <p className="px-1 py-2 text-sm text-muted">
              {status?.state === 'failed'
                ? `Versão ${status.currentVersion}.`
                : (status?.message ??
                  (status?.currentVersion
                    ? `Versão ${status.currentVersion}. Nenhuma atualização publicada.`
                    : 'Nenhuma atualização publicada.'))}
            </p>
          )}
        </div>
      ) : null}
    </div>
  );
}
