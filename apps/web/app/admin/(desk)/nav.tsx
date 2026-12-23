'use client';

import { IconBuildingStore, IconDiamond, IconDownload, IconLayoutDashboard } from '@tabler/icons-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { cn } from '@/lib/styles';

const ITEMS = [
  { href: '/admin', label: 'Visão geral', icon: IconLayoutDashboard, exact: true },
  { href: '/admin/empresas', label: 'Empresas', icon: IconBuildingStore, exact: false },
  { href: '/admin/planos', label: 'Planos', icon: IconDiamond, exact: false },
  { href: '/admin/downloads', label: 'Downloads', icon: IconDownload, exact: false },
] as const;

export function AdminNav(): React.ReactNode {
  const pathname = usePathname();
  return (
    <nav aria-label="Painel do sistema" className="grid grid-cols-4 gap-1 lg:grid-cols-1">
      {ITEMS.map((item) => {
        const current = item.exact ? pathname === item.href : pathname.startsWith(item.href);
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={current ? 'page' : undefined}
            className={cn(
              'admin-nav-link relative flex min-h-12 min-w-0 flex-col items-center justify-center gap-1 rounded-2xl px-1 py-1.5 text-center text-xs font-medium text-muted transition-colors hover:bg-surface-subtle hover:text-foreground sm:flex-row sm:gap-2 sm:text-sm lg:min-h-11 lg:justify-start lg:gap-3 lg:px-3.5 lg:text-left',
              current && 'font-semibold',
            )}
          >
            <Icon className="size-5 shrink-0" aria-hidden="true" />
            <span className="max-w-full truncate">{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
