import { CircleHelp } from 'lucide-react';

import { Card } from '@/components/ui/page';

export function FormSection({
  id,
  title,
  description,
  children,
}: {
  id: string;
  title: string;
  description?: string;
  children: React.ReactNode;
}): React.ReactNode {
  return (
    <Card className="scroll-mt-24 p-5 sm:p-6">
      <div id={id}>
        <h2 className="text-lg font-semibold">{title}</h2>
        {description ? <p className="mt-1 text-sm text-muted">{description}</p> : null}
      </div>
      <div className="mt-5 grid gap-5 sm:grid-cols-2">{children}</div>
    </Card>
  );
}

export function SectionIndex({
  items,
}: {
  items: Array<{ id: string; label: string }>;
}): React.ReactNode {
  return (
    <Card className="sticky top-24 hidden h-fit p-4 xl:block">
      <p className="px-2 text-xs font-semibold uppercase tracking-wide text-muted">Nesta página</p>
      <nav className="mt-2" aria-label="Seções do formulário">
        {items.map((item) => (
          <a
            key={item.id}
            href={`#${item.id}`}
            className="block rounded-lg px-2 py-2 text-sm text-muted hover:bg-surface-subtle hover:text-foreground"
          >
            {item.label}
          </a>
        ))}
      </nav>
    </Card>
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
        <CircleHelp className="size-5 text-primary" aria-hidden="true" />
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
