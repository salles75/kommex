'use client';

import { IconBoxMultiple, IconCash, IconChartBar, IconChevronRight } from '@tabler/icons-react';
import Link from 'next/link';

import { ReportsNav } from '@/components/reports/reports-nav';
import { Card, PageHeader } from '@/components/ui/page';

const groups = [
  {
    href: '/relatorios/financeiro',
    title: 'Financeiro',
    text: 'Vendas do período, valores e o que cada funcionário vendeu. O filtro é por data.',
    icon: IconCash,
  },
  {
    href: '/relatorios/estoque',
    title: 'Estoque',
    text: 'Quantidade atual, o que entrou, o que saiu e o que está abaixo do mínimo.',
    icon: IconBoxMultiple,
  },
  {
    href: '/relatorios/curva-abc',
    title: 'Curva ABC',
    text: 'O que mais vendeu no período, por valor ou quantidade, com depósito, vendedor, categoria, marca e canal.',
    icon: IconChartBar,
  },
];

export default function ReportsPage(): React.ReactNode {
  return (
    <div className="space-y-4">
      <PageHeader
        title="Relatórios"
        description="Cada grupo tem a própria página. Os números vêm da API: esta tela não recalcula venda nem estoque."
      />
      <ReportsNav />
      <div className="grid gap-3 md:grid-cols-2">
        {groups.map((group) => (
          <Link key={group.href} href={group.href} className="block">
            <Card className="flex h-full items-start gap-4 p-5 transition-colors hover:border-primary/30">
              <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-primary-soft text-primary">
                <group.icon className="size-5" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center justify-between gap-3">
                  <span className="text-lg font-semibold">{group.title}</span>
                  <IconChevronRight className="size-4 text-muted" aria-hidden="true" />
                </span>
                <span className="mt-1 block text-sm leading-6 text-muted">{group.text}</span>
              </span>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  );
}
