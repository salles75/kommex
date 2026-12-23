import { IconDownload } from '@tabler/icons-react';
import type { Metadata } from 'next';
import Link from 'next/link';

import { Button } from '@/components/ui/button';
import { formatBytes, publishedRelease, type ReleaseRow } from '@/lib/platform/releases';

export const metadata: Metadata = {
  title: 'Download',
  description: 'Baixe o instalador do Kommex para o computador da loja.',
};

export const dynamic = 'force-dynamic';

const STEPS = [
  'Baixe o instalador no computador da loja.',
  'Abra o arquivo e siga as instruções da tela.',
  'Abra o Kommex e entre com a empresa, o e-mail e a senha.',
];

function systemOf(fileName: string): string {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.exe') || lower.endsWith('.msi') || lower.endsWith('.zip')) return 'Windows';
  return 'Linux';
}

function formatDate(value: string | null): string {
  if (!value) return '—';
  return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'long', timeZone: 'America/Sao_Paulo' }).format(new Date(value));
}

async function loadRelease(): Promise<ReleaseRow | null> {
  try {
    return await publishedRelease();
  } catch (error) {
    console.error('[site] download', error);
    return null;
  }
}

export default async function DownloadPage(): Promise<React.ReactNode> {
  const release = await loadRelease();
  const notes = release?.notes.split('\n').map((line) => line.trim()).filter(Boolean) ?? [];

  return (
    <main>
      <section className="border-b border-border bg-primary-soft">
        <div className="mx-auto w-full max-w-[1600px] px-5 py-14 sm:px-8 sm:py-20 lg:px-12 xl:px-16">
          <p className="text-sm font-semibold text-primary">Download</p>
          <h1 className="mt-3 max-w-2xl text-4xl font-semibold leading-[1.06] tracking-[-0.04em] text-foreground sm:text-5xl xl:text-[3.5rem]">
            Baixe o Kommex para o computador
          </h1>
          <p className="mt-4 max-w-[54ch] text-base leading-relaxed text-muted sm:text-lg">
            Instale o aplicativo na máquina da loja para operar o caixa e acompanhar o estoque com agilidade.
          </p>
        </div>
      </section>

      <section className="mx-auto w-full max-w-[1600px] px-5 py-14 sm:px-8 sm:py-20 lg:px-12 xl:px-16">
        <div className="max-w-5xl">
          <article className="overflow-hidden rounded-3xl border border-border bg-surface">
            <div className="flex flex-col gap-5 border-b border-border p-6 sm:flex-row sm:items-center sm:justify-between sm:p-9">
              <div className="flex items-center gap-4">
                <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-[var(--area-fiscal-bg)] text-[var(--area-fiscal-ink)]">
                  <IconDownload className="size-7" aria-hidden="true" />
                </span>
                <div>
                  <div className="flex flex-wrap items-center gap-3">
                    <h2 className="text-2xl font-semibold tracking-[-0.02em] text-foreground">Kommex para computador</h2>
                    {release ? (
                      <span className="rounded-full bg-[var(--area-vendas-bg)] px-3 py-1 text-xs font-semibold text-[var(--area-vendas-ink)]">
                        Disponível
                      </span>
                    ) : (
                      <span className="rounded-full bg-[var(--area-financas-bg)] px-3 py-1 text-xs font-semibold text-[var(--area-financas-ink)]">
                        Em breve
                      </span>
                    )}
                  </div>
                  {release ? <p className="mt-1 text-sm text-muted">Versão {release.version}</p> : null}
                </div>
              </div>

              <div className="shrink-0">
                {release ? (
                  <Button asChild className="w-full px-7 sm:w-auto">
                    <a href="/download/arquivo" download>
                      Baixar
                    </a>
                  </Button>
                ) : (
                  <Button disabled className="w-full px-7 sm:w-auto">
                    Em breve
                  </Button>
                )}
              </div>
            </div>

            <div className="p-6 sm:p-9">
              {release ? (
                <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  {[
                    ['Versão', release.version],
                    ['Data', formatDate(release.published_at)],
                    ['Tamanho', formatBytes(release.size_bytes)],
                    ['Sistema', systemOf(release.file_name)],
                  ].map(([label, value]) => (
                    <div key={label} className="rounded-2xl border border-border bg-background px-4 py-4">
                      <dt className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</dt>
                      <dd className="mt-1.5 text-sm font-semibold text-foreground">{value}</dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <div className="rounded-2xl border border-[var(--area-financas-border)] bg-[var(--area-financas-bg)] px-5 py-4 text-sm text-foreground">
                  <p className="font-semibold text-[var(--area-financas-ink)]">Em breve</p>
                  <p className="mt-1 max-w-[64ch] leading-relaxed text-muted">
                    O instalador para computador será liberado em breve. Enquanto isso, você já pode acessar sua conta direto
                    pelo navegador.
                  </p>
                </div>
              )}

              <div className="mt-9 grid gap-10 border-t border-border pt-8 md:grid-cols-2">
                {notes.length ? (
                  <section>
                    <h3 className="text-lg font-semibold tracking-tight text-foreground">Notas da versão</h3>
                    <ul className="mt-4 divide-y divide-border text-sm text-muted">
                      {notes.map((note, index) => (
                        <li key={`${index}-${note}`} className="py-3 leading-relaxed first:pt-1 last:pb-0">
                          {note}
                        </li>
                      ))}
                    </ul>
                  </section>
                ) : null}

                <section>
                  <h3 className="text-lg font-semibold tracking-tight text-foreground">Como instalar</h3>
                  <ol className="mt-4 space-y-3.5 text-sm text-muted">
                    {STEPS.map((step, index) => (
                      <li key={step} className="flex items-start gap-3">
                        <span className="grid size-6 shrink-0 place-items-center rounded-full bg-[var(--area-fiscal-bg)] text-xs font-semibold text-[var(--area-fiscal-ink)]">
                          {index + 1}
                        </span>
                        <span className="pt-0.5 leading-relaxed">{step}</span>
                      </li>
                    ))}
                  </ol>
                </section>
              </div>

              <div className="mt-9 flex flex-wrap items-center justify-between gap-4 border-t border-border pt-6">
                <p className="text-sm text-muted">Quer usar direto pelo navegador? Entre na sua conta agora.</p>
                <Button asChild variant="secondary">
                  <Link href="/entrar">Entrar</Link>
                </Button>
              </div>
            </div>
          </article>
        </div>
      </section>
    </main>
  );
}
