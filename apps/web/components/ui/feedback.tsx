import { IconAlertCircle, IconInbox, IconLoader2 } from '@tabler/icons-react';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/styles';

export function LoadingState({
  label = 'Carregando...',
  compact = false,
}: {
  label?: string;
  compact?: boolean;
}): React.ReactNode {
  if (compact) {
    return (
      <div className="flex min-h-40 flex-col items-center justify-center gap-3 text-muted" role="status">
        <IconLoader2 className="size-6 animate-spin motion-reduce:animate-none" aria-hidden="true" />
        <span className="text-sm">{label}</span>
      </div>
    );
  }

  return (
    <div
      className={cn(
        'flex min-h-[clamp(14rem,48vh,30rem)] w-full items-center justify-center p-4',
        'text-muted',
      )}
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <span className="sr-only">{label}</span>
      <div className="loading-placeholder grid w-full max-w-5xl gap-4 sm:grid-cols-3" aria-hidden="true">
        <span className="h-24 rounded-2xl border border-border bg-surface-subtle" />
        <span className="h-24 rounded-2xl border border-border bg-surface-subtle" />
        <span className="h-24 rounded-2xl border border-border bg-surface-subtle" />
        <span className="h-44 rounded-2xl border border-border bg-surface-subtle sm:col-span-2" />
        <span className="h-44 rounded-2xl border border-border bg-surface-subtle" />
      </div>
    </div>
  );
}

export function EmptyState({
  title,
  message,
  action,
}: {
  title: string;
  message: string;
  action?: React.ReactNode;
}): React.ReactNode {
  return (
    <div className="flex min-h-56 flex-col items-center justify-center px-6 py-10 text-center">
      <span className="rounded-xl bg-surface-subtle p-3 text-muted">
        <IconInbox className="size-6" aria-hidden="true" />
      </span>
      <h3 className="mt-4 font-semibold">{title}</h3>
      <p className="mt-1 max-w-md text-sm text-muted">{message}</p>
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

export function ErrorState({
  title = 'Não foi possível carregar',
  message,
  onRetry,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
}): React.ReactNode {
  return (
    <div
      className="flex min-h-56 flex-col items-center justify-center px-6 py-10 text-center"
      role="alert"
    >
      <span className="rounded-xl bg-danger-soft p-3 text-danger">
        <IconAlertCircle className="size-6" aria-hidden="true" />
      </span>
      <h3 className="mt-4 font-semibold">{title}</h3>
      <p className="mt-1 max-w-md text-sm text-muted">{message}</p>
      {onRetry ? (
        <Button className="mt-5" variant="secondary" onClick={onRetry}>
          Tentar novamente
        </Button>
      ) : null}
    </div>
  );
}

export function InlineAlert({
  children,
  tone = 'danger',
}: {
  children: React.ReactNode;
  tone?: 'danger' | 'success';
}): React.ReactNode {
  return (
    <div
      className={
        tone === 'danger'
          ? 'rounded-lg bg-danger-soft px-3 py-2.5 text-sm text-danger'
          : 'rounded-lg bg-success-soft px-3 py-2.5 text-sm text-success'
      }
      role={tone === 'danger' ? 'alert' : 'status'}
    >
      {children}
    </div>
  );
}
