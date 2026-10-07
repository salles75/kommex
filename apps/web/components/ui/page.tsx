import { cn } from '@/lib/styles';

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
    <header className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-[-0.03em] text-foreground">{title}</h1>
        {description ? <p className="mt-0.5 text-xs text-muted sm:text-sm">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}

export function StickyPageLayout({
  header,
  toolbar,
  children,
}: {
  header: React.ReactNode;
  toolbar?: React.ReactNode;
  children: React.ReactNode;
}): React.ReactNode {
  return (
    <div className="flex min-h-full flex-col">
      <div className="sticky top-0 z-20 space-y-3 bg-background pb-3">
        {header}
        {toolbar}
      </div>
      <div className="relative min-h-0 flex-1 overflow-auto">
        {children}
      </div>
    </div>
  );
}

export function Card({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}): React.ReactNode {
  return (
    <section
      className={cn(
        'surface-enter rounded-2xl border border-border bg-surface shadow-card',
        className,
      )}
    >
      {children}
    </section>
  );
}

export function Badge({
  tone = 'neutral',
  children,
}: {
  tone?: 'neutral' | 'success' | 'warning' | 'danger';
  children: React.ReactNode;
}): React.ReactNode {
  const tones = {
    neutral: 'bg-surface-subtle text-muted',
    success: 'bg-success-soft text-success',
    warning: 'bg-warning-soft text-warning',
    danger: 'bg-danger-soft text-danger',
  };
  return (
    <span className={cn('inline-flex rounded-full px-2.5 py-1 text-xs font-semibold', tones[tone])}>
      {children}
    </span>
  );
}
