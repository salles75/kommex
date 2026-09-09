import { AlertCircle, Inbox, LoaderCircle } from 'lucide-react';

import { Button } from '@/components/ui/button';

export function LoadingState({ label = 'Carregando...' }: { label?: string }): React.ReactNode {
  return (
    <div
      className="flex min-h-40 flex-col items-center justify-center gap-3 text-muted"
      role="status"
    >
      <LoaderCircle className="size-6 animate-spin" aria-hidden="true" />
      <span className="text-sm">{label}</span>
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
        <Inbox className="size-6" aria-hidden="true" />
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
        <AlertCircle className="size-6" aria-hidden="true" />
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
