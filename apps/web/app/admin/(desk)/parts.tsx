import { PanelError } from '@/lib/platform/core';
import { PLAN_NAMES, type PlanTier } from '@/lib/plans/pricing';
import { cn } from '@/lib/styles';

export const PLAN_TONE: Record<PlanTier, { chip: string; bar: string; ring: string }> = {
  prata: {
    chip: 'border-[var(--plan-prata-border)] bg-[var(--plan-prata-bg)] text-[var(--plan-prata-ink)]',
    bar: 'bg-[var(--plan-prata-ink)]',
    ring: 'border-[var(--plan-prata-border)]',
  },
  ouro: {
    chip: 'border-[var(--plan-ouro-border)] bg-[var(--plan-ouro-bg)] text-[var(--plan-ouro-ink)]',
    bar: 'bg-[var(--plan-ouro-ink)]',
    ring: 'border-[var(--plan-ouro-border)]',
  },
  diamante: {
    chip: 'border-[var(--plan-diamante-border)] bg-[var(--plan-diamante-bg)] text-[var(--plan-diamante-ink)]',
    bar: 'bg-[var(--plan-diamante-ink)]',
    ring: 'border-[var(--plan-diamante-border)]',
  },
};

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
}): React.ReactNode {
  return (
    <header className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-3xl font-semibold tracking-[-0.04em] text-[var(--admin-petrol)] sm:text-4xl">{title}</h1>
        {description ? <p className="mt-2 max-w-[62ch] text-sm leading-relaxed text-muted sm:text-base">{description}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap gap-2">{actions}</div> : null}
    </header>
  );
}

export function Card({
  children,
  className,
  as: Tag = 'section',
}: {
  children: React.ReactNode;
  className?: string;
  as?: 'section' | 'article' | 'div';
}): React.ReactNode {
  return <Tag className={cn('rounded-3xl border border-border bg-surface p-5 sm:p-6', className)}>{children}</Tag>;
}

export function PlanBadge({ tier }: { tier: PlanTier | null }): React.ReactNode {
  if (!tier) {
    return (
      <span className="inline-flex items-center rounded-full border border-border px-2.5 py-0.5 text-xs font-medium text-muted">
        Sem plano
      </span>
    );
  }
  return (
    <span className={cn('inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold', PLAN_TONE[tier].chip)}>
      {PLAN_NAMES[tier]}
    </span>
  );
}

export function StatusBadge({ active }: { active: boolean }): React.ReactNode {
  return active ? (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--admin-mint-soft)] px-2.5 py-0.5 text-xs font-semibold text-[var(--admin-mint-ink)]">
      Ativa
    </span>
  ) : (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--admin-sun-soft)] px-2.5 py-0.5 text-xs font-semibold text-[var(--admin-sun-ink)]">
      Inativa
    </span>
  );
}

export function SectionError({ message }: { message: string }): React.ReactNode {
  return (
    <div role="alert" className="rounded-2xl border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger">
      {message}
    </div>
  );
}

/** Mostra só mensagens escritas para o painel; erro de banco vira texto genérico. */
export function errorMessage(error: unknown, fallback: string): string {
  return error instanceof PanelError ? error.message : fallback;
}
