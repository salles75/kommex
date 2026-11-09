'use client';

import { IconAlertCircle, IconInbox } from '@tabler/icons-react';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { detailFor } from '@/lib/failure';
import { cn } from '@/lib/styles';

export function LoadingState({
  label = 'Carregando...',
  compact = false,
}: {
  label?: string;
  compact?: boolean;
}): React.ReactNode {
  const rows = compact ? 2 : 5;
  return (
    <div role="status" aria-live="polite" aria-busy="true" aria-label={label} className="grid gap-3">
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, index) => (
        <div
          key={index}
          className={cn(
            'rounded-2xl border border-border bg-surface shadow-card',
            compact ? 'px-4 py-3' : 'px-4 py-4',
          )}
        >
          <div className="flex items-center gap-3">
            <div className="size-10 shrink-0 animate-pulse rounded-xl bg-surface-subtle motion-reduce:animate-none" />
            <div className="grid min-w-0 flex-1 gap-2">
              <div className="h-3 w-1/3 animate-pulse rounded-full bg-surface-subtle motion-reduce:animate-none" />
              <div className="h-3 w-1/2 animate-pulse rounded-full bg-surface-subtle motion-reduce:animate-none" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

export function CountLabel({
  loading,
  value,
  singular,
  plural,
}: {
  loading: boolean;
  value: number;
  singular: string;
  plural: string;
}): React.ReactNode {
  if (loading) {
    return (
      <span
        className="inline-block h-3 w-16 animate-pulse rounded-full bg-surface-subtle align-middle motion-reduce:animate-none"
        aria-hidden="true"
      />
    );
  }
  return (
    <span aria-live="polite">
      {value} {value === 1 ? singular : plural}
    </span>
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
      <ErrorDetails detail={detailFor(message)} />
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
  tone?: 'danger' | 'success' | 'neutral';
}): React.ReactNode {
  return (
    <div
      className={
        tone === 'danger'
          ? 'rounded-lg bg-danger-soft px-3 py-2.5 text-sm text-danger'
          : tone === 'success'
            ? 'rounded-lg bg-success-soft px-3 py-2.5 text-sm text-success'
            : 'rounded-lg bg-surface-subtle px-3 py-2.5 text-sm text-muted'
      }
      role={tone === 'danger' ? 'alert' : 'status'}
    >
      {children}
      {tone === 'danger' && typeof children === 'string' ? <ErrorDetails detail={detailFor(children)} /> : null}
    </div>
  );
}

function ErrorDetails({ detail }: { detail: string | null }): React.ReactNode {
  const [open, setOpen] = useState(false);
  if (!detail) return null;
  return (
    <div className="mt-2">
      <button
        type="button"
        className="text-xs font-semibold underline decoration-current underline-offset-2"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        {open ? 'Ocultar informações' : 'Exibir mais informações'}
      </button>
      {open ? (
        <pre className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-md bg-surface px-2 py-2 text-left font-mono text-xs text-foreground">
          {detail}
        </pre>
      ) : null}
    </div>
  );
}
