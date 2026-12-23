import Link from 'next/link';

import { listPlans } from '@/lib/platform/plans';
import { PLAN_NAMES, isPlanTier, type PlanDraft } from '@/lib/plans/pricing';
import { cn } from '@/lib/styles';

import { PLAN_TONE, PageHeader, SectionError, errorMessage } from '../parts';
import { PlanEditor } from './plan-editor';

export default async function PlansAdminPage({ searchParams }: { searchParams: Promise<{ plano?: string }> }) {
  const { plano } = await searchParams;
  let plans: PlanDraft[] = [];
  let failure: string | null = null;
  try {
    plans = await listPlans();
  } catch (error) {
    console.error('[admin] planos', error);
    failure = errorMessage(error, 'Não foi possível ler os planos.');
  }
  const selected = plans.find((plan) => plan.tier === (isPlanTier(plano) ? plano : 'ouro')) ?? plans[0];
  const activeCount = plans.filter((plan) => plan.active).length;

  return (
    <>
      <PageHeader
        title="Planos"
        description="Escolha quais dos três planos aparecem no site, com preço, desconto e recursos. Nada aqui gera cobrança."
      />
      {failure ? <SectionError message={failure} /> : null}
      {!failure && plans.length === 0 ? (
        <SectionError message="Os planos ainda não existem na nuvem. Aplique as migrations da API." />
      ) : null}

      {selected ? (
        <>
          <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <nav aria-label="Planos" className="flex gap-2 overflow-x-auto">
              {plans.map((plan) => {
                const current = plan.tier === selected.tier;
                return (
                  <Link
                    key={plan.tier}
                    href={`/admin/planos?plano=${plan.tier}`}
                    aria-current={current ? 'page' : undefined}
                    className={cn(
                      'flex min-h-11 shrink-0 items-center gap-2.5 rounded-full border px-4 text-sm font-semibold transition-colors',
                      current ? PLAN_TONE[plan.tier].chip : 'border-border bg-surface text-muted hover:text-foreground',
                    )}
                  >
                    {PLAN_NAMES[plan.tier]}
                    <span
                      className={cn('size-2 rounded-full', plan.active ? 'bg-[var(--admin-mint)]' : 'bg-border')}
                      aria-label={plan.active ? 'no site' : 'fora do site'}
                    />
                  </Link>
                );
              })}
            </nav>
            <p className="text-sm text-muted" aria-live="polite">
              {activeCount === 0 ? 'Nenhum plano no site.' : `${activeCount} de 3 no site.`}
            </p>
          </div>
          <PlanEditor key={selected.tier} plan={selected} />
        </>
      ) : null}
    </>
  );
}
