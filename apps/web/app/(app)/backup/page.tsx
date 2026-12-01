'use client';

import { IconArchive, IconLoader2 } from '@tabler/icons-react';
import { useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import { InlineAlert, LoadingState } from '@/components/ui/feedback';
import { Card, PageHeader } from '@/components/ui/page';
import { usePermission } from '@/lib/access';
import { ApiError, apiFetch, httpError } from '@/lib/api';
import { describeFailure } from '@/lib/failure';
import { StoreBackupPanel } from './store-panel';

interface BackupScope {
  id: string;
  label: string;
}

interface BackupDescription {
  scopes: BackupScope[];
  lan: { name: string; port: number } | null;
}

export default function BackupPage(): React.ReactNode {
  const access = usePermission('organization.write');
  const [scopes, setScopes] = useState<BackupScope[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!access.ready || !access.allowed) {
      setLoading(false);
      return;
    }
    let active = true;
    void apiFetch<BackupDescription>('backup', undefined, { fresh: true })
      .then((payload) => {
        if (!active) return;
        setScopes(payload.scopes);
        setSelected(payload.scopes.map((scope) => scope.id));
      })
      .catch((caught) => {
        if (active) setError(describeFailure(caught, 'Não foi possível abrir o backup.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [access.ready, access.allowed]);

  const allSelected = scopes.length > 0 && selected.length === scopes.length;

  function toggleAll(): void {
    setSaved(false);
    setSelected(allSelected ? [] : scopes.map((scope) => scope.id));
  }

  function toggle(id: string): void {
    setSaved(false);
    setSelected((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  }

  async function download(): Promise<void> {
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      const response = await fetch('/api/backend/backup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scopes: selected }),
      });
      if (!response.ok) {
        const raw = await response.text();
        let payload: unknown = null;
        if (raw) {
          try {
            payload = JSON.parse(raw) as unknown;
          } catch {
            payload = null;
          }
        }
        throw httpError(payload, response.status);
      }
      const blob = await response.blob();
      const disposition = response.headers.get('content-disposition') ?? '';
      const matched = /filename="([^"]+)"/.exec(disposition);
      const name = matched?.[1] ?? 'kommex-backup.json';
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = name;
      link.click();
      URL.revokeObjectURL(url);
      setSaved(true);
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? describeFailure(caught, 'Não foi possível gerar o backup.')
          : describeFailure(caught, 'Não foi possível gerar o backup.'),
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto grid w-full max-w-3xl gap-4">
      <PageHeader
        title="Backup"
        description="O backup do computador protege o banco local. A cópia JSON abaixo é só um arquivo para levar na mão."
      />
      {access.ready && !access.allowed ? (
        <InlineAlert>Sua função não gera backup da empresa.</InlineAlert>
      ) : null}
      {loading ? <LoadingState label="Carregando o backup" compact /> : null}
      {error ? <InlineAlert>{error}</InlineAlert> : null}
      {access.allowed ? <StoreBackupPanel /> : null}
      {!loading && access.allowed ? (
        <>
          <Card className="grid gap-4 px-5 py-4">
            <label className="flex items-center gap-3 text-sm font-semibold text-foreground">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={allSelected}
                onChange={toggleAll}
              />
              Tudo
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              {scopes.map((scope) => (
                <label key={scope.id} className="flex items-center gap-3 text-sm text-foreground">
                  <input
                    type="checkbox"
                    className="size-4 accent-primary"
                    checked={selected.includes(scope.id)}
                    onChange={() => toggle(scope.id)}
                  />
                  {scope.label}
                </label>
              ))}
            </div>
            <p className="text-xs leading-relaxed text-muted">
              O arquivo guarda as informações marcadas, inclusive senhas protegidas e o certificado
              quando o fiscal entra na escolha. Guarde-o fora deste computador.
            </p>
            {saved ? <InlineAlert tone="success">Backup gerado neste computador.</InlineAlert> : null}
            <div>
              <Button disabled={saving || selected.length === 0} onClick={() => void download()}>
                {saving ? <IconLoader2 className="size-4 animate-spin" /> : <IconArchive className="size-4" />}
                Gerar backup
              </Button>
            </div>
          </Card>
        </>
      ) : null}
    </div>
  );
}
