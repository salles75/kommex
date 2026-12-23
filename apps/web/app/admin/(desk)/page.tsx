import { IconArrowRight, IconPlus } from '@tabler/icons-react';
import Link from 'next/link';

import { Button } from '@/components/ui/button';
import { platformOverview, type PlatformOverview } from '@/lib/platform/companies';
import { listPlans } from '@/lib/platform/plans';
import { formatBytes, publishedRelease, type ReleaseRow } from '@/lib/platform/releases';
import { PLAN_NAMES, PLAN_TIERS, type PlanDraft } from '@/lib/plans/pricing';
import { cn } from '@/lib/styles';

import { Card, PLAN_TONE, PageHeader, SectionError, errorMessage } from './parts';

async function settle<T>(work: Promise<T>, label: string): Promise<{ data: T | null; error: string | null }> {
  try {
    return { data: await work, error: null };
  } catch (error) {
    console.error(`[admin] ${label}`, error);
    return { data: null, error: errorMessage(error, `Não foi possível ler ${label}.`) };
  }
}

function formatDate(value: string | null): string {
  if (!value) return '—';
  return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium', timeZone: 'America/Sao_Paulo' }).format(new Date(value));
}

export default async function OverviewPage() {
  const [overview, plans, release] = await Promise.all([
    settle(platformOverview(), 'as empresas'),
    settle(listPlans(), 'os planos'),
    settle(publishedRelease(), 'a versão publicada'),
  ]);

  return (
    <>
      <PageHeader
        title="Visão geral"
        description="Como estão as empresas, os planos e o instalador publicado agora."
        actions={
          <Button asChild>
            <Link href="/admin/empresas?nova=1">
              <IconPlus className="size-4" aria-hidden="true" />
              Nova empresa
            </Link>
          </Button>
        }
      />

      {overview.error ? <SectionError message={overview.error} /> : null}
      {overview.data ? <Totals overview={overview.data} /> : null}

      <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Card>
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-lg font-semibold tracking-tight">Empresas por plano</h2>
            <Link href="/admin/empresas" className="text-sm font-medium text-primary hover:underline">
              Ver empresas
            </Link>
          </div>
          {overview.data ? <ByPlan overview={overview.data} plans={plans.data} /> : null}
          {overview.error ? <p className="mt-4 text-sm text-muted">Sem dados enquanto a leitura falhar.</p> : null}
          {plans.error ? <div className="mt-4"><SectionError message={plans.error} /></div> : null}
        </Card>

        <Card>
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-lg font-semibold tracking-tight">Versão publicada</h2>
            <Link href="/admin/downloads" className="text-sm font-medium text-primary hover:underline">
              Downloads
            </Link>
          </div>
          {release.error ? <div className="mt-4"><SectionError message={release.error} /></div> : null}
          {!release.error ? <Published release={release.data} /> : null}
        </Card>
      </div>
    </>
  );
}

function Totals({ overview }: { overview: PlatformOverview }) {
  const items = [
    { label: 'Empresas', value: overview.total, accent: 'bg-[var(--admin-petrol)]', href: '/admin/empresas' },
    { label: 'Ativas', value: overview.active, accent: 'bg-[var(--admin-mint)]', href: '/admin/empresas?status=active' },
    { label: 'Inativas', value: overview.inactive, accent: 'bg-[var(--admin-sun)]', href: '/admin/empresas?status=inactive' },
  ];
  return (
    <dl className="grid gap-4 sm:grid-cols-3">
      {items.map((item) => (
        <Link
          key={item.label}
          href={item.href}
          className="group rounded-3xl border border-border bg-surface p-5 transition-colors hover:border-primary/30 sm:p-6"
        >
          <span className={cn('block h-1.5 w-10 rounded-full', item.accent)} aria-hidden="true" />
          <dt className="mt-4 text-sm font-medium text-muted">{item.label}</dt>
          <dd className="mt-1 flex items-end justify-between gap-3">
            <span className="text-4xl font-semibold tracking-[-0.04em] tabular-nums">{item.value}</span>
            <IconArrowRight
              className="size-5 text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-primary"
              aria-hidden="true"
            />
          </dd>
        </Link>
      ))}
    </dl>
  );
}

function ByPlan({ overview, plans }: { overview: PlatformOverview; plans: PlanDraft[] | null }) {
  const peak = Math.max(1, ...Object.values(overview.byPlan));
  const activeTiers = new Set(plans?.filter((plan) => plan.active).map((plan) => plan.tier));
  const rows = [
    ...PLAN_TIERS.map((tier) => ({ key: tier, label: PLAN_NAMES[tier], count: overview.byPlan[tier], bar: PLAN_TONE[tier].bar, tier })),
    { key: 'none', label: 'Sem plano', count: overview.byPlan.none, bar: 'bg-muted/45', tier: null },
  ];
  return (
    <>
      <ul className="mt-6 grid gap-4">
        {rows.map((row) => (
          <li key={row.key} className="grid grid-cols-[7rem_minmax(0,1fr)_3rem] items-center gap-4">
            <span className="flex flex-col">
              <span className="text-sm font-semibold">{row.label}</span>
              {row.tier ? (
                <span className="text-xs text-muted">{activeTiers.has(row.tier) ? 'No site' : 'Fora do site'}</span>
              ) : null}
            </span>
            <span className="h-3 overflow-hidden rounded-full bg-surface-subtle" aria-hidden="true">
              <span className={cn('block h-full rounded-full', row.bar)} style={{ width: `${(row.count / peak) * 100}%` }} />
            </span>
            <span className="text-right text-sm font-semibold tabular-nums">{row.count}</span>
          </li>
        ))}
      </ul>
      {plans ? (
        <p className="mt-6 text-sm text-muted">
          {activeTiers.size === 0
            ? 'Nenhum plano aparece no site ainda.'
            : `${activeTiers.size} de 3 planos aparecem em /planos.`}{' '}
          <Link href="/admin/planos" className="font-medium text-primary hover:underline">
            Editar planos
          </Link>
        </p>
      ) : null}
    </>
  );
}

function Published({ release }: { release: ReleaseRow | null }) {
  if (!release) {
    return (
      <div className="mt-6 rounded-2xl border border-dashed border-border px-5 py-8 text-center">
        <p className="font-semibold">Nenhuma versão no ar</p>
        <p className="mt-1 text-sm text-muted">A página /download mostra “Em breve” até você publicar um instalador.</p>
        <Button asChild variant="secondary" className="mt-5">
          <Link href="/admin/downloads">Enviar instalador</Link>
        </Button>
      </div>
    );
  }
  return (
    <div className="mt-6">
      <p className="text-4xl font-semibold tracking-[-0.04em]">{release.version}</p>
      <dl className="mt-5 grid grid-cols-2 gap-4 text-sm">
        <div>
          <dt className="text-muted">Publicada em</dt>
          <dd className="mt-0.5 font-medium">{formatDate(release.published_at)}</dd>
        </div>
        <div>
          <dt className="text-muted">Tamanho</dt>
          <dd className="mt-0.5 font-medium">{formatBytes(release.size_bytes)}</dd>
        </div>
        <div className="col-span-2">
          <dt className="text-muted">Arquivo</dt>
          <dd className="mt-0.5 truncate font-medium">{release.file_name}</dd>
        </div>
      </dl>
    </div>
  );
}
