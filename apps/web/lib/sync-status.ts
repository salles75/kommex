'use client';

import { useEffect, useRef, useState } from 'react';

import { apiFetch } from '@/lib/api';

export interface SyncStatus {
  configured: boolean;
  online: boolean;
  ready: boolean;
  opening: boolean;
  maintenance: boolean;
  consult: boolean;
  phase: 'local' | 'offline' | 'sincronizando' | 'em-dia';
  pending: number;
  lastSyncAt: string | null;
  lastError: string | null;
  progress: number;
  alerts: Array<{ kind: 'payment' | 'stock'; reason: string; createdAt: string }>;
  backup: {
    enabled: boolean;
    lastBackupAt: string | null;
    lastBackupOk: boolean | null;
    nextBackupAt: string | null;
    stale: boolean;
    lowDisk: boolean;
    running: boolean;
    phase: string | null;
  } | null;
}

export function useSyncStatus(onAdvance?: () => void): SyncStatus | null {
  const [status, setStatus] = useState<SyncStatus | null>(null);
  const advance = useRef(onAdvance);
  const seen = useRef('');
  advance.current = onAdvance;

  useEffect(() => {
    let active = true;
    const load = () => {
      void apiFetch<SyncStatus>('sync/status')
        .then((next) => {
          if (!active) return;
          const mark = `${next.lastSyncAt}|${next.pending}|${next.ready}|${next.phase}|${next.maintenance}`;
          if (seen.current && seen.current !== mark) advance.current?.();
          seen.current = mark;
          setStatus(next);
        })
        .catch(() => {
          if (!active) return;
          setStatus((current) =>
            current
              ? { ...current, online: false, phase: current.maintenance ? 'offline' : 'offline' }
              : null,
          );
        });
    };
    load();
    const timer = window.setInterval(load, 3000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  return status;
}

export function syncLabel(status: SyncStatus | null): string | null {
  if (!status?.configured) return null;
  if (status.maintenance) return 'Sistema em manutenção.';
  if (status.consult) return 'Somente consulta. Este computador não grava nem sincroniza.';
  if (!status.ready) return `Atualizando a loja antes de liberar o caixa. Etapa ${status.progress}.`;
  if (status.phase === 'offline') return 'Offline. A venda fica neste caixa e segue quando a nuvem voltar.';
  if (status.phase === 'sincronizando') {
    return `Sincronizando. ${status.pending} ${status.pending === 1 ? 'item pendente' : 'itens pendentes'}.`;
  }
  return null;
}

export function pendingOnOtherComputers(replicaSyncedAt: string | null | undefined, configured: boolean): boolean {
  return configured && replicaSyncedAt === null;
}
