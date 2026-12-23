import Link from 'next/link';

import {
  PLAN_NAMES,
  formatBRL,
  formatDiscount,
  periodsOf,
  priceBreakdown,
  type BillingPeriod,
  type PlanDraft,
  type PlanTier,
} from '@/lib/plans/pricing';
import { cn } from '@/lib/styles';

const TONE: Record<PlanTier, { border: string; strip: string; ink: string; tint: string; badge: string }> = {
  prata: {
    border: 'border-[var(--plan-prata-border)]',
    strip: 'bg-[var(--plan-prata-ink)]',
    ink: 'text-[var(--plan-prata-ink)]',
    tint: 'bg-[var(--plan-prata-bg)]',
    badge: 'bg-[var(--plan-prata-bg)] text-[var(--plan-prata-ink)] border-[var(--plan-prata-border)]',
  },
  ouro: {
    border: 'border-[var(--plan-ouro-border)]',
    strip: 'bg-[var(--plan-ouro-border)]',
    ink: 'text-[var(--plan-ouro-ink)]',
    tint: 'bg-[var(--plan-ouro-bg)]',
    badge: 'bg-[var(--plan-ouro-bg)] text-[var(--plan-ouro-ink)] border-[var(--plan-ouro-border)]',
  },
  diamante: {
    border: 'border-[var(--plan-diamante-border)]',
    strip: 'bg-[var(--plan-diamante-ink)]',
    ink: 'text-[var(--plan-diamante-ink)]',
    tint: 'bg-[var(--plan-diamante-bg)]',
    badge: 'bg-[var(--plan-diamante-bg)] text-[var(--plan-diamante-ink)] border-[var(--plan-diamante-border)]',
  },
};

const SUFFIX: Record<BillingPeriod, string> = { monthly: '/mês', annual: '/ano' };

export function PlanCard({
  plan,
  period,
  preview = false,
}: {
  plan: PlanDraft;
  period: BillingPeriod;
  preview?: boolean;
}): React.ReactNode {
  const tone = TONE[plan.tier];
  const available = periodsOf(plan);
  const shown = plan[period].price !== null ? period : available[0];
  const price = shown ? plan[shown] : null;
  const breakdown = price?.price != null ? priceBreakdown(price.price, price.discount) : null;

  return (
    <article
      className={cn(
        'relative flex h-full flex-col overflow-hidden rounded-3xl border bg-surface',
        plan.featured ? 'border-2' : '',
        tone.border,
      )}
    >
      <span className={cn('block h-1.5 w-full', tone.strip)} aria-hidden="true" />
      <div className="flex flex-1 flex-col p-7 sm:p-8">
        <div className="flex items-center justify-between gap-3">
          <h2 className={cn('text-2xl font-semibold tracking-[-0.02em]', tone.ink)}>{PLAN_NAMES[plan.tier]}</h2>
          {plan.featured ? (
            <span className={cn('rounded-full border px-3 py-1 text-xs font-semibold', tone.badge)}>Mais popular</span>
          ) : null}
        </div>
        {plan.description ? (
          <p className="mt-3 text-sm leading-relaxed text-muted sm:text-base">{plan.description}</p>
        ) : null}

        <div className={cn('mt-7 rounded-2xl px-5 py-5', tone.tint)}>
          {breakdown && shown ? (
            <>
              {breakdown.hasDiscount ? (
                <div className="flex flex-wrap items-center gap-2">
                  <s className="text-sm text-muted" aria-label={`De ${formatBRL(breakdown.original)}`}>
                    {formatBRL(breakdown.original)}
                  </s>
                  <span className="rounded-full bg-surface px-2.5 py-0.5 text-xs font-semibold text-[var(--area-vendas-ink)]">
                    {formatDiscount(price!.discount)}
                  </span>
                </div>
              ) : null}
              <p className="mt-1 flex items-baseline gap-1.5 text-foreground">
                <span className="text-4xl font-semibold tracking-[-0.03em] tabular-nums">{formatBRL(breakdown.final)}</span>
                <span className="text-sm font-medium text-muted">{SUFFIX[shown]}</span>
              </p>
              {shown !== period ? (
                <p className="mt-1 text-xs text-muted">Só no plano {shown === 'monthly' ? 'mensal' : 'anual'}.</p>
              ) : null}
            </>
          ) : (
            <p className="text-3xl font-semibold tracking-[-0.03em] text-foreground">A definir</p>
          )}
        </div>

        {plan.features.length ? (
          <ul className="mt-7 flex-1 divide-y divide-border text-sm text-foreground sm:text-[0.95rem]">
            {plan.features.map((feature, index) => (
              <li key={`${index}-${feature}`} className="py-3 first:pt-0 last:pb-0">
                {feature}
              </li>
            ))}
          </ul>
        ) : (
          <div className="flex-1" />
        )}

        {preview ? (
          <span
            className={cn(
              'mt-9 inline-flex min-h-11 w-full items-center justify-center rounded-full px-5 text-sm font-semibold',
              plan.featured ? 'bg-primary text-on-primary' : 'border border-border bg-surface text-foreground',
            )}
            aria-hidden="true"
          >
            Entrar
          </span>
        ) : (
          <Link
            href="/entrar"
            className={cn(
              'mt-9 inline-flex min-h-11 w-full items-center justify-center rounded-full px-5 text-sm font-semibold transition-colors',
              plan.featured
                ? 'bg-primary text-on-primary hover:bg-primary-hover'
                : 'border border-border bg-surface text-foreground hover:border-primary/25 hover:bg-primary-soft',
            )}
          >
            Entrar
          </Link>
        )}
      </div>
    </article>
  );
}

export function PeriodToggle({
  value,
  onChange,
}: {
  value: BillingPeriod;
  onChange: (period: BillingPeriod) => void;
}): React.ReactNode {
  return (
    <div role="radiogroup" aria-label="Forma de pagamento" className="inline-flex rounded-full border border-border bg-surface p-1">
      {(['monthly', 'annual'] as const).map((option) => (
        <button
          key={option}
          type="button"
          role="radio"
          aria-checked={value === option}
          onClick={() => onChange(option)}
          className={cn(
            'min-h-10 rounded-full px-5 text-sm font-semibold transition-colors',
            value === option ? 'bg-primary text-on-primary' : 'text-muted hover:text-foreground',
          )}
        >
          {option === 'monthly' ? 'Mensal' : 'Anual'}
        </button>
      ))}
    </div>
  );
}
