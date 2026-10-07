'use client';

import {
  IconArrowsLeftRight,
  IconBoxMultiple,
  IconBuildingWarehouse,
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
  { href: '/estoque/contagens', label: 'Contagens', icon: IconBoxMultiple, permission: 'inventory.count' },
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
    <nav aria-label="Operações de estoque" className="flex flex-wrap gap-2">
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
              'inline-flex min-h-10 items-center gap-2 rounded-md border px-3 py-2 text-sm font-medium',
              active
                ? 'border-primary bg-primary text-on-primary'
                : 'border-transparent text-muted hover:border-border hover:bg-surface hover:text-foreground',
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
