'use client';

import {
  IconArrowsLeftRight,
  IconBoxMultiple,
  IconPackage,
  IconNotes,
  IconBasket,
  IconShoppingCart,
  IconTruck,
  IconArrowBackUp,
  IconUsers,
  IconCreditCard,
  IconBuildingStore,
} from '@tabler/icons-react';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';

import { ErrorState, LoadingState } from '@/components/ui/feedback';
import { usePermission } from '@/lib/access';
import { Card } from '@/components/ui/page';
import { describeAuditEvent } from '@/lib/audit-label';
import { formatCurrency, formatDate, formatNumber } from '@/lib/format';
import { loadSession } from '@/lib/session';
import {
  dashboardAuditResource,
  dashboardResource,
  loadDashboard,
  loadRecentAudit,
} from '@/lib/screen-data';
import { useResource } from '@/lib/use-resource';

export default function DashboardPage(): React.ReactNode {
  const loader = useCallback(() => loadDashboard(), []);
  const { data, error, loading, reload } = useResource(loader, dashboardResource);
  const auditAccess = usePermission('audit.read');
  const auditLoader = useCallback(() => {
    if (!auditAccess.allowed) return Promise.resolve(null);
    return loadRecentAudit();
  }, [auditAccess.allowed]);
  const audit = useResource(
    auditLoader,
    auditAccess.allowed ? dashboardAuditResource : undefined,
  );
  const [firstName, setFirstName] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void loadSession()
      .then((session) => {
        const name = session?.name?.trim().split(/\s+/)[0];
        if (active && name) setFirstName(name);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="space-y-6">
      <section>
        <p className="text-sm text-muted">{firstName ? `Olá, ${firstName}.` : 'Olá.'}</p>
        <h1 className="mt-1 text-3xl font-semibold tracking-[-0.04em]">Em que vamos trabalhar hoje?</h1>
        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
          {modules.map((module) => (
            <Link
              key={module.href}
              href={module.href}
              className="flex min-h-28 flex-col justify-between rounded-2xl border border-border bg-surface p-4 shadow-card transition hover:-translate-y-0.5"
            >
              <span className={`grid size-10 place-items-center rounded-xl ${module.tone}`}>
                <module.icon className="size-5" stroke={1.75} aria-hidden="true" />
              </span>
              <span className="text-sm font-semibold leading-tight">{module.label}</span>
            </Link>
          ))}
        </div>
      </section>

      {loading ? <LoadingState label="Carregando indicadores..." /> : null}
      {error ? <ErrorState message={error} onRetry={reload} /> : null}
      {data ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
            <Metric label="Clientes" value={formatNumber(data.customers)} icon={IconUsers} />
            <Metric label="Produtos" value={formatNumber(data.products)} icon={IconPackage} />
            <Metric
              label="Receita confirmada"
              value={formatCurrency(data.revenue)}
              icon={IconCreditCard}
            />
            <Metric
              label="Pedidos confirmados"
              value={formatNumber(data.orders)}
              icon={IconShoppingCart}
            />
            <Metric
              label="Quantidade em estoque"
              value={formatNumber(data.stockQuantity)}
              icon={IconBoxMultiple}
            />
            {data.suppliers !== undefined ? (
              <Metric label="Fornecedores" value={formatNumber(data.suppliers)} icon={IconTruck} />
            ) : null}
            {data.openPurchaseOrders !== undefined ? (
              <Metric
                label="Compras em aberto"
                value={formatNumber(data.openPurchaseOrders)}
                icon={IconBasket}
              />
            ) : null}
            {data.reservedStockQuantity !== undefined ? (
              <Metric
                label="Estoque reservado"
                value={formatNumber(data.reservedStockQuantity)}
                icon={IconBoxMultiple}
                attention={data.reservedStockQuantity > 0}
              />
            ) : null}
            {data.openTransfers !== undefined ? (
              <Metric
                label="Transferências em aberto"
                value={formatNumber(data.openTransfers)}
                icon={IconArrowsLeftRight}
              />
            ) : null}
            {data.openReturns !== undefined ? (
              <Metric
                label="Devoluções em aberto"
                value={formatNumber(data.openReturns)}
                icon={IconArrowBackUp}
              />
            ) : null}
          </div>
          {audit.data?.items.length ? (
            <Card className="p-5 sm:p-6">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <h2 className="text-lg font-semibold">Eventos recentes</h2>
                  <p className="mt-1 text-sm text-muted">
                    O que aconteceu na operação. Abra Auditoria para ver o histórico.
                  </p>
                </div>
                <Link
                  href="/auditoria"
                  className="inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-primary hover:underline"
                >
                  <IconNotes className="size-4" />
                  Ver auditoria
                </Link>
              </div>
              <ul className="mt-5 divide-y">
                {audit.data.items.map((event) => {
                  const described = describeAuditEvent(event);
                  return (
                  <li
                    key={event.id}
                    className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div>
                      <p className="text-sm font-medium">{described.title}</p>
                      <p className="text-xs text-muted">
                        {event.actorEmail ?? 'Sistema'}
                        {described.detail ? ` · ${described.detail}` : ''}
                      </p>
                    </div>
                    <p className="text-xs text-muted">{formatDate(event.createdAt)}</p>
                  </li>
                  );
                })}
              </ul>
            </Card>
          ) : null}
          {Object.values(data).every((value) => value === 0 || value === null) ? (
            <Card className="p-5 sm:p-6">
              <h2 className="text-lg font-semibold">Comece por aqui</h2>
              <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted">
                Cadastre clientes e produtos, registre o saldo inicial em Estoque e então crie sua
                primeira venda. Os indicadores passam a mostrar esses dados.
              </p>
            </Card>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

const modules = [
  { href: '/vendas', label: 'Vendas e pedidos', icon: IconShoppingCart, tone: 'bg-primary-soft text-primary' },
  { href: '/pdv', label: 'PDV', icon: IconBuildingStore, tone: 'bg-success-soft text-success' },
  { href: '/estoque', label: 'Estoque', icon: IconBoxMultiple, tone: 'bg-warning-soft text-warning' },
  { href: '/financeiro', label: 'Finanças', icon: IconCreditCard, tone: 'bg-primary-soft text-primary' },
  { href: '/clientes', label: 'Clientes', icon: IconUsers, tone: 'bg-success-soft text-success' },
  { href: '/compras', label: 'Compras', icon: IconBasket, tone: 'bg-warning-soft text-warning' },
] as const;

function Metric({
  label,
  value,
  icon: Icon,
  attention,
}: {
  label: string;
  value: string;
  icon: typeof IconUsers;
  attention?: boolean;
}): React.ReactNode {
  return (
    <Card className="p-4">
      <div className="flex items-center gap-2">
        <span
          className={
            attention
              ? 'grid size-8 place-items-center rounded-lg bg-warning-soft text-warning'
              : 'grid size-8 place-items-center rounded-lg bg-primary-soft text-primary'
          }
        >
          <Icon className="size-4" />
        </span>
        <p className="text-xs font-medium text-muted">{label}</p>
      </div>
      <p className="mt-4 text-3xl font-semibold tracking-[-0.04em]">{value}</p>
    </Card>
  );
}
