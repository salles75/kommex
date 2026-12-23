import { IconExternalLink } from '@tabler/icons-react';

import { deleteReleaseAction, publishReleaseAction, unpublishReleaseAction } from '@/app/admin/platform-actions';
import { ConfirmSubmit } from '@/app/admin/ui';
import { EmptyState } from '@/components/ui/feedback';
import { formatBytes, listReleases, maxReleaseBytes, type ReleaseRow } from '@/lib/platform/releases';
import { cn } from '@/lib/styles';

import { PageHeader, SectionError, errorMessage } from '../parts';
import { Uploader } from './uploader';

const ACCEPT = '.exe,.msi,.zip,.deb,.rpm,.AppImage,.gz,.sh';

function formatDate(value: string | null): string {
  if (!value) return '—';
  return new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'America/Sao_Paulo',
  }).format(new Date(value));
}

export default async function DownloadsPage() {
  let releases: ReleaseRow[] = [];
  let failure: string | null = null;
  try {
    releases = await listReleases();
  } catch (error) {
    console.error('[admin] downloads', error);
    failure = errorMessage(error, 'Não foi possível ler as versões.');
  }
  const published = releases.find((release) => release.published) ?? null;

  return (
    <>
      <PageHeader
        title="Downloads"
        description="Envie o instalador, escreva as notas e escolha qual versão aparece em /download."
        actions={
          <a
            href="/download"
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-11 items-center gap-2 rounded-full border border-border bg-surface px-5 text-sm font-semibold hover:bg-primary-soft"
          >
            Ver /download
            <IconExternalLink className="size-4" aria-hidden="true" />
          </a>
        }
      />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <Uploader maxBytes={maxReleaseBytes()} accept={ACCEPT} />

        <section className="overflow-hidden rounded-3xl border border-border bg-surface">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4 sm:px-6">
            <div>
              <h2 className="text-lg font-semibold tracking-tight">Versões</h2>
              <p className="text-sm text-muted">
                {published ? `No ar: ${published.version}` : 'Nenhuma no ar. /download mostra “Em breve”.'}
              </p>
            </div>
            {published ? (
              <form action={unpublishReleaseAction}>
                <ConfirmSubmit
                  label="Tirar do ar"
                  title="Tirar o download do ar?"
                  message="A página /download volta a mostrar “Em breve”. O arquivo continua guardado."
                  variant="secondary"
                />
              </form>
            ) : null}
          </div>

          {failure ? (
            <div className="p-5">
              <SectionError message={failure} />
            </div>
          ) : releases.length === 0 ? (
            <EmptyState title="Nenhuma versão enviada" message="Envie o primeiro instalador pelo formulário." />
          ) : (
            <ul className="divide-y divide-border">
              {releases.map((release) => (
                <li
                  key={release.id}
                  className={cn('grid gap-3 px-5 py-4 sm:px-6', release.published && 'bg-[var(--admin-mint-soft)]/60')}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2">
                        <span className="text-lg font-semibold tracking-tight">{release.version}</span>
                        {release.published ? (
                          <span className="rounded-full bg-[var(--admin-mint-soft)] px-2.5 py-0.5 text-xs font-semibold text-[var(--admin-mint-ink)]">
                            Publicada
                          </span>
                        ) : null}
                      </p>
                      <p className="mt-0.5 truncate text-sm text-muted">
                        {release.file_name} · {formatBytes(release.size_bytes)} · enviada {formatDate(release.created_at)}
                      </p>
                      <p className="mt-0.5 truncate font-mono text-[0.7rem] text-muted" title={release.sha256}>
                        SHA-256 {release.sha256.slice(0, 16)}…
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {!release.published ? (
                        <>
                          <form action={publishReleaseAction}>
                            <input type="hidden" name="id" value={release.id} />
                            <ConfirmSubmit
                              label="Publicar"
                              title={`Publicar a versão ${release.version}?`}
                              message={
                                published
                                  ? `Ela substitui a ${published.version} em /download.`
                                  : 'Ela passa a ser baixada em /download.'
                              }
                              variant="primary"
                            />
                          </form>
                          <form action={deleteReleaseAction}>
                            <input type="hidden" name="id" value={release.id} />
                            <ConfirmSubmit
                              label="Excluir"
                              title={`Excluir a versão ${release.version}?`}
                              message="O arquivo é apagado do servidor. Isso não pode ser desfeito."
                              variant="ghost"
                              danger
                            />
                          </form>
                        </>
                      ) : null}
                    </div>
                  </div>
                  {release.notes ? (
                    <p className="whitespace-pre-line text-sm leading-relaxed text-muted">{release.notes}</p>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
