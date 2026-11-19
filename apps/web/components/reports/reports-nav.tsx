'use client';

import { IconBoxMultiple, IconCash, IconChartBar, IconLayoutGrid } from '@tabler/icons-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { cn } from '@/lib/styles';

const items = [
  { href: '/relatorios', label: 'Grupos', icon: IconLayoutGrid, exact: true },
  { href: '/relatorios/financeiro', label: 'Financeiro', icon: IconCash },
  { href: '/relatorios/estoque', label: 'Estoque', icon: IconBoxMultiple },
  { href: '/relatorios/curva-abc', label: 'Curva ABC', icon: IconChartBar },
];

export function ReportsNav(): React.ReactNode {
  const pathname = usePathname();
  return (
    <nav aria-label="Grupos de relatórios" className="overflow-x-auto">
      <div className="flex w-max min-w-full gap-1 rounded-2xl border border-border bg-surface p-1">
        {items.map((item) => {
          const active = item.exact ? pathname === item.href : pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'inline-flex min-h-10 shrink-0 items-center gap-2 rounded-full px-3 text-sm font-semibold transition-colors',
                active ? 'bg-primary text-on-primary shadow-sm' : 'text-muted hover:bg-surface-subtle hover:text-foreground',
              )}
            >
              <item.icon className="size-4" aria-hidden="true" />
              {item.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
