'use client';

import { ArrowLeftRight, Boxes, FileUp, MapPin } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { cn } from '@/lib/styles';

const items = [
  { href: '/estoque', label: 'Saldos', icon: Boxes, exact: true },
  { href: '/estoque/localizacoes', label: 'Localizações', icon: MapPin },
  { href: '/estoque/transferencias', label: 'Transferências', icon: ArrowLeftRight },
  { href: '/compras/importar-nfe', label: 'Importar NF-e', icon: FileUp },
];

export function InventoryNav(): React.ReactNode {
  const pathname = usePathname();
  return (
    <nav aria-label="Operações de estoque" className="flex flex-wrap gap-2">
      {items.map((item) => {
        const active = item.exact
          ? pathname === item.href
          : pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'inline-flex min-h-10 items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium',
              active
                ? 'bg-primary-soft text-primary'
                : 'text-muted hover:bg-surface-subtle hover:text-foreground',
            )}
          >
            <item.icon className="size-4" aria-hidden="true" />
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
