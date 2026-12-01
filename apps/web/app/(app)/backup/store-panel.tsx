'use client';

import { useCallback, useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import { InlineAlert } from '@/components/ui/feedback';
import { Field, Input } from '@/components/ui/fields';
import { Card } from '@/components/ui/page';
import { useAccess } from '@/lib/access';
import { ApiError, apiFetch } from '@/lib/api';
import { formatLocalDate } from '@/lib/format';
import { describeFailure } from '@/lib/failure';

interface Settings {
  enabled: boolean;
  everyHours: number | null;
  dailyAt: string | null;
  onClose: boolean;
  directory: string;
  secondDirectory: string | null;
  keepCount: number;
  cloudUpload: boolean;
  staleDays: number;
  lowDiskMb: number;
}

interface RunRow {
  id: string;
  file_name: string;
  bytes: string | number;
  status: string;
  detail: string | null;
  finished_at: string | null;
}

interface Summary {
  stale: boolean;
  lowDisk: boolean;
  running: boolean;
  phase: string | null;
  lastBackupAt: string | null;
  lastBackupOk: boolean | null;
  nextBackupAt: string | null;
}

interface Inspected {
  path: string;
  blocked: boolean;
  foreign: boolean;
  schema: 'same' | 'older' | 'newer';
  companyName: string | null;
  stamp: { schemaVersion: string; stampedAt: string | null; organizationId: string | null };
  current: Record<string, number>;
  incoming: Record<string, number | null>;
}

const PHASES = ['Preparando', 'Gravando', 'Verificando', 'Copiando', 'Concluído'];

export function StoreBackupPanel(): React.ReactNode {
  const access = useAccess();
  const owner = access.user?.role === 'OWNER';
  const [settings, setSettings] = useState<Settings | null>(null);
  const [runs, setRuns] = useState<RunRow[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [inspected, setInspected] = useState<Inspected | null>(null);
  const [word, setWord] = useState('');
  const [sendWord, setSendWord] = useState('');
  const [cloudMode, setCloudMode] = useState<'merge' | 'local'>('merge');
  const [adopt, setAdopt] = useState<'assume' | 'consult'>('assume');
  const [openSessions, setOpenSessions] = useState<number | null>(null);

  const load = useCallback(() => {
    void apiFetch<{ settings: Settings; runs: RunRow[]; summary: Summary | null }>('backup/store', undefined, { fresh: true })
      .then((payload) => {
        setSettings(payload.settings);
        setRuns(payload.runs);
        setSummary(payload.summary);
      })
      .catch((caught) => setError(describeFailure(caught, 'Não foi possível abrir o backup.')));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!summary?.running) return;
    const timer = window.setInterval(load, 2000);
    return () => window.clearInterval(timer);
  }, [load, summary?.running]);

  if (!settings) return error ? <InlineAlert tone="danger">{error}</InlineAlert> : null;

  const phaseIndex = Math.max(0, PHASES.indexOf(summary?.phase ?? ''));

  async function save(): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      const saved = await apiFetch<Settings>('backup/store', { method: 'PUT', body: JSON.stringify(settings) });
      setSettings(saved);
      setNote('Configuração do backup salva.');
    } catch (caught) {
      setError(describeFailure(caught, 'Não foi possível salvar o backup.'));
    } finally {
      setBusy(false);
    }
  }

  async function runNow(): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      const result = await apiFetch<{ ok: boolean; detail: string | null }>('backup/store/run', { method: 'POST' });
      setNote(result.ok ? 'Backup concluído.' : result.detail);
      load();
    } catch (caught) {
      setError(describeFailure(caught, 'Não foi possível fazer o backup.'));
    } finally {
      setBusy(false);
    }
  }

  async function closeStore(confirm: boolean): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      const result = await apiFetch<{ openSessions: number; done: boolean; detail: string | null }>('backup/store/close', {
        method: 'POST',
        body: JSON.stringify({ confirm }),
      });
      setOpenSessions(result.openSessions);
      if (result.done) {
        setNote(result.detail ?? 'Fechamento concluído. A fila fica para a próxima abertura se a nuvem não respondeu.');
        load();
      }
    } catch (caught) {
      setError(describeFailure(caught, 'Não foi possível fechar.'));
    } finally {
      setBusy(false);
    }
  }

  async function download(id: string, name: string): Promise<void> {
    const response = await fetch(`/api/backend/backup/store/runs/${id}/file`);
    if (!response.ok) {
      setError('Não foi possível baixar o backup.');
      return;
    }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    URL.revokeObjectURL(url);
  }

  async function onFile(file: File | null): Promise<void> {
    if (!file) return;
    setBusy(true);
    setError(null);
    setInspected(null);
    try {
      const response = await fetch('/api/backup/upload', { method: 'POST', body: file });
      const payload = (await response.json()) as Inspected & { message?: string };
      if (!response.ok) throw new ApiError(payload.message ?? 'Não foi possível ler o backup.', response.status);
      setInspected(payload);
    } catch (caught) {
      setError(describeFailure(caught, 'Não foi possível ler o backup.'));
    } finally {
      setBusy(false);
    }
  }

  async function restore(): Promise<void> {
    if (!inspected) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch('backup/store/restore', {
        method: 'POST',
        body: JSON.stringify({
          path: inspected.path,
          confirmation: word,
          cloud: cloudMode,
          adopt: inspected.foreign ? adopt : undefined,
          localConfirmation: cloudMode === 'local' ? sendWord : undefined,
        }),
      });
      window.location.assign('/dashboard');
    } catch (caught) {
      setError(describeFailure(caught, 'Não foi possível importar o backup.'));
      setBusy(false);
    }
  }

  return (
    <Card className="grid gap-4 px-5 py-4">
      <div>
        <h2 className="text-sm font-semibold">Backup do computador</h2>
        <p className="mt-1 text-sm text-muted">
          Cópia compactada do banco deste PC. Roda em segundo plano e não trava o caixa.
        </p>
      </div>
      {summary?.stale ? <InlineAlert tone="danger">O último backup bem-sucedido passou de {settings.staleDays} dias.</InlineAlert> : null}
      {summary?.lowDisk ? <InlineAlert tone="danger">O disco de destino está com pouco espaço.</InlineAlert> : null}
      {summary?.running ? (
        <div>
          <p className="text-sm">{summary.phase ?? 'Preparando'}</p>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface-subtle">
            <div className="h-full bg-primary" style={{ width: `${Math.min(100, ((phaseIndex + 1) / PHASES.length) * 100)}%` }} />
          </div>
        </div>
      ) : null}
      <label className="flex items-center gap-3 text-sm">
        <input type="checkbox" className="size-4 accent-primary" checked={settings.enabled} onChange={(event) => setSettings({ ...settings, enabled: event.target.checked })} />
        Backup automático
      </label>
      <label className="flex items-center gap-3 text-sm">
        <input type="checkbox" className="size-4 accent-primary" checked={settings.onClose} onChange={(event) => setSettings({ ...settings, onClose: event.target.checked })} />
        Ao fechar o sistema
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="backup-hours" label="A cada quantas horas" info="Vazio deixa só o horário diário e o fechamento.">
          <Input id="backup-hours" value={settings.everyHours ?? ''} onChange={(event) => setSettings({ ...settings, everyHours: event.target.value ? Number(event.target.value) : null })} />
        </Field>
        <Field id="backup-time" label="Horário diário" info="Formato 18:45. Se o PC estiver desligado, o backup sai na próxima abertura.">
          <Input id="backup-time" value={settings.dailyAt ?? ''} placeholder="18:45" onChange={(event) => setSettings({ ...settings, dailyAt: event.target.value })} />
        </Field>
        <Field id="backup-dir" label="Pasta">
          <Input id="backup-dir" value={settings.directory} onChange={(event) => setSettings({ ...settings, directory: event.target.value })} />
        </Field>
        <Field id="backup-second" label="Segundo destino" info="Pen drive, HD externo ou pasta de rede. Pode ficar vazio.">
          <Input id="backup-second" value={settings.secondDirectory ?? ''} onChange={(event) => setSettings({ ...settings, secondDirectory: event.target.value })} />
        </Field>
        <Field id="backup-keep" label="Quantidade a manter">
          <Input id="backup-keep" value={String(settings.keepCount)} onChange={(event) => setSettings({ ...settings, keepCount: Number(event.target.value) })} />
        </Field>
        <Field id="backup-stale" label="Avisar depois de quantos dias">
          <Input id="backup-stale" value={String(settings.staleDays)} onChange={(event) => setSettings({ ...settings, staleDays: Number(event.target.value) })} />
        </Field>
      </div>
      <label className="flex items-center gap-3 text-sm">
        <input type="checkbox" className="size-4 accent-primary" checked={settings.cloudUpload} onChange={(event) => setSettings({ ...settings, cloudUpload: event.target.checked })} />
        Enviar também para a nuvem (desligado até haver um destino configurado)
      </label>
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={busy} onClick={() => void save()}>Salvar</Button>
        <Button type="button" variant="secondary" disabled={busy} onClick={() => void runNow()}>Fazer backup agora</Button>
        <Button type="button" variant="secondary" disabled={busy} onClick={() => void closeStore(false)}>Fechar a loja</Button>
      </div>
      {openSessions != null ? (
        <div className="grid gap-2">
          <InlineAlert>
            {openSessions === 0
              ? 'Não há caixa aberto.'
              : `${openSessions === 1 ? 'Há 1 caixa aberto' : `Há ${openSessions} caixas abertos`}. Confirme para sincronizar e gerar o backup mesmo assim.`}
          </InlineAlert>
          <Button type="button" disabled={busy} onClick={() => void closeStore(true)}>Confirmar fechamento</Button>
        </div>
      ) : null}
      <p className="text-sm text-muted">
        Último backup: {summary?.lastBackupAt ? `${formatLocalDate(summary.lastBackupAt)} · ${summary.lastBackupOk ? 'concluído' : 'falhou'}` : 'ainda não feito'}
        {summary?.nextBackupAt ? ` · próximo ${formatLocalDate(summary.nextBackupAt)}` : ''}
      </p>
      <ul className="divide-y">
        {runs.map((run) => (
          <li key={run.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
            <span>
              {run.file_name} · {formatBytes(run.bytes)} · {run.status === 'success' ? 'concluído' : 'falhou'}
              {run.finished_at ? ` · ${formatLocalDate(run.finished_at)}` : ''}
            </span>
            {run.status === 'success' ? (
              <span className="flex gap-2">
                <Button type="button" variant="secondary" onClick={() => void download(run.id, run.file_name)}>Baixar</Button>
              </span>
            ) : null}
          </li>
        ))}
      </ul>
      {owner ? (
        <div className="grid gap-3 border-t pt-4">
          <h3 className="text-sm font-semibold">Importar backup</h3>
          <label className="grid gap-1 text-sm" htmlFor="backup-file">
            Arquivo .backup
            <input
              id="backup-file"
              className="text-sm"
              type="file"
              accept=".backup,application/octet-stream"
              onChange={(event) => void onFile(event.target.files?.[0] ?? null)}
            />
          </label>
          {inspected ? (
            <div className="grid gap-2 text-sm">
              <p>
                {inspected.stamp.stampedAt ? formatLocalDate(inspected.stamp.stampedAt) : 'Sem data'} · {inspected.companyName ?? inspected.stamp.organizationId ?? 'Empresa'} · versão {inspected.stamp.schemaVersion}
                {inspected.schema === 'older' ? ' · o sistema aplica as atualizações que faltam' : ''}
              </p>
              {inspected.blocked ? <InlineAlert tone="danger">Este backup é mais novo que o Kommex instalado. Atualize o sistema antes de importar.</InlineAlert> : null}
              <ul>
                {Object.keys(inspected.current).map((table) => (
                  <li key={table}>
                    {table}: agora {inspected.current[table]} · backup {inspected.incoming[table] ?? '—'}
                  </li>
                ))}
              </ul>
              {inspected.foreign ? (
                <label className="grid gap-1">
                  Este backup é de outra instalação
                  <select className="h-10 rounded-md border border-border bg-surface px-3" value={adopt} onChange={(event) => setAdopt(event.target.value === 'consult' ? 'consult' : 'assume')}>
                    <option value="assume">Assumir como esta instalação</option>
                    <option value="consult">Somente consultar</option>
                  </select>
                </label>
              ) : null}
              <label className="grid gap-1">
                Nuvem depois da importação
                <select className="h-10 rounded-md border border-border bg-surface px-3" value={cloudMode} onChange={(event) => setCloudMode(event.target.value === 'local' ? 'local' : 'merge')}>
                  <option value="merge">Mesclar, trazendo o que a nuvem tem de mais novo</option>
                  <option value="local">Enviar o local como fonte da verdade</option>
                </select>
              </label>
              <Field id="backup-word" label="Digite RESTAURAR">
                <Input id="backup-word" value={word} onChange={(event) => setWord(event.target.value)} />
              </Field>
              {cloudMode === 'local' ? (
                <Field id="backup-send" label="Digite ENVIAR">
                  <Input id="backup-send" value={sendWord} onChange={(event) => setSendWord(event.target.value)} />
                </Field>
              ) : null}
              <Button type="button" disabled={busy || inspected.blocked} onClick={() => void restore()}>Importar</Button>
            </div>
          ) : null}
        </div>
      ) : null}
      {note ? <InlineAlert tone="success">{note}</InlineAlert> : null}
      {error ? <InlineAlert tone="danger">{error}</InlineAlert> : null}
    </Card>
  );
}

function formatBytes(value: string | number): string {
  const bytes = Number(value);
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024 * 1024) return `${Math.ceil(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
