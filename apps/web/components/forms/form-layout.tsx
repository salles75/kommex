import { IconHelp } from '@tabler/icons-react';

import { Card } from '@/components/ui/page';

export function FormSection({
  id,
  title,
  description,
  disabled = false,
  icon: Icon,
  children,
}: {
  id: string;
  title: string;
  description?: string;
  disabled?: boolean;
  icon?: React.ComponentType<{ className?: string }>;
  children: React.ReactNode;
}): React.ReactNode {
  return (
    <Card className="scroll-mt-24 p-5 sm:p-6">
      <div id={id} className="flex items-start gap-3">
        {Icon ? (
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary">
            <Icon className="size-5" aria-hidden="true" />
          </span>
        ) : null}
        <div className="min-w-0">
          <h2 className="text-lg font-semibold">{title}</h2>
          {description ? <p className="mt-1 text-sm text-muted">{description}</p> : null}
        </div>
      </div>
      <fieldset disabled={disabled} className="m-0 mt-5 grid min-w-0 gap-5 border-0 p-0 sm:grid-cols-2">
        {children}
      </fieldset>
    </Card>
  );
}

export function SectionIndex({
  items,
}: {
  items: Array<{ id: string; label: string; tone?: 'ready' | 'needed' | 'later'; note?: string }>;
}): React.ReactNode {
  const dot = {
    ready: 'bg-success',
    needed: 'bg-warning',
    later: 'bg-border',
  };
  return (
    <Card className="sticky top-4 hidden h-fit p-4 xl:block">
      <p className="px-2 text-xs font-semibold uppercase tracking-wide text-muted">Nesta página</p>
      <nav className="mt-2" aria-label="Seções do formulário">
        {items.map((item) => (
          <a
            key={item.id}
            href={`#${item.id}`}
            title={item.note}
            className="flex items-center gap-2 rounded-lg px-2 py-2 text-sm text-muted hover:bg-surface-subtle hover:text-foreground"
          >
            <span
              className={`size-2 shrink-0 rounded-full ${dot[item.tone ?? 'ready']}`}
              aria-hidden="true"
            />
            {item.label}
          </a>
        ))}
      </nav>
    </Card>
  );
}

export function FormActions({ children }: { children: React.ReactNode }): React.ReactNode {
  return (
    <div className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-background px-4 py-3 print:hidden lg:left-[84px]">
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">{children}</div>
    </div>
  );
}

export function FormAside({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}): React.ReactNode {
  return (
    <Card className="h-fit p-5 sm:p-6">
      <div className="flex items-center gap-2">
        <IconHelp className="size-5 text-primary" aria-hidden="true" />
        <h2 className="font-semibold">{title}</h2>
      </div>
      <div className="mt-4 space-y-3 text-sm leading-relaxed text-muted">{children}</div>
    </Card>
  );
}

export function DetailGrid({ children }: { children: React.ReactNode }): React.ReactNode {
  return <dl className="mt-5 grid gap-x-6 gap-y-5 sm:grid-cols-2">{children}</dl>;
}

export function DetailItem({
  label,
  value,
  wide,
}: {
  label: string;
  value: React.ReactNode;
  wide?: boolean;
}): React.ReactNode {
  return (
    <div className={wide ? 'sm:col-span-2' : undefined}>
      <dt className="text-xs font-medium uppercase tracking-wide text-muted">{label}</dt>
      <dd className="mt-1 break-words text-sm font-medium">{value || 'Não informado'}</dd>
    </div>
  );
}
