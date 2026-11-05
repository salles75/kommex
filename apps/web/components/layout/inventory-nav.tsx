'use client';

import {
  IconArrowsLeftRight,
  IconBoxMultiple,
  IconBuildingWarehouse,
  IconClipboardCheck,
  IconFileUpload,
  IconMapPin,
} from '@tabler/icons-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { usePermission } from '@/lib/access';
import { cn } from '@/lib/styles';

const items = [
  { href: '/estoque', label: 'Saldos', icon: IconBoxMultiple, exact: true },
  { href: '/estoque/depositos', label: 'Depósitos', icon: IconBuildingWarehouse },
  { href: '/estoque/localizacoes', label: 'Localizações', icon: IconMapPin },
  { href: '/estoque/transferencias', label: 'Transferências', icon: IconArrowsLeftRight },
  { href: '/estoque/contagens', label: 'Contagens', icon: IconClipboardCheck, permission: 'inventory.count' },
  { href: '/compras/importar-nfe', label: 'Importar NF-e', icon: IconFileUpload, permission: 'purchases.nfe.import' },
];

export function InventoryNav(): React.ReactNode {
  const pathname = usePathname();
  const count = usePermission('inventory.count');
  const importNfe = usePermission('purchases.nfe.import');
  const visible = items.filter((item) => {
    if (item.permission === 'inventory.count') return count.allowed;
    if (item.permission === 'purchases.nfe.import') return importNfe.allowed;
    return true;
  });
  return (
    <nav aria-label="Operações de estoque" className="overflow-x-auto">
      <div className="flex w-max min-w-full gap-1 rounded-2xl border border-border bg-surface p-1">
        {visible.map((item) => {
          const active = item.exact
            ? pathname === item.href
            : pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'inline-flex min-h-10 shrink-0 items-center gap-2 rounded-full px-3 text-sm font-semibold transition-colors',
                active
                  ? 'bg-primary text-on-primary shadow-sm'
                  : 'text-muted hover:bg-surface-subtle hover:text-foreground',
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
