'use client';

import {
  IconArrowBackUp,
  IconArrowsLeftRight,
  IconBasket,
  IconBoxMultiple,
  IconBuildingStore,
  IconCreditCard,
  IconNotes,
  IconReceipt,
  IconShield,
  IconShoppingCart,
  IconTruck,
  IconUsers,
} from '@tabler/icons-react';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';

import { ErrorState, LoadingState } from '@/components/ui/feedback';
import { Card } from '@/components/ui/page';
import { usePermission } from '@/lib/access';
import { describeAuditEvent } from '@/lib/audit-label';
import { formatCurrency, formatDate, formatNumber } from '@/lib/format';
import { loadSession } from '@/lib/session';
import {
  dashboardAuditResource,
  dashboardResource,
  loadDashboard,
  loadRecentAudit,
} from '@/lib/screen-data';
import { cn } from '@/lib/styles';
import type { AuditEventView, DashboardView } from '@/lib/types';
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
  const [organization, setOrganization] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void loadSession()
      .then((session) => {
        const name = session?.name?.trim().split(/\s+/)[0];
        if (!active) return;
        if (name) setFirstName(name);
        const company = session?.organization?.name?.trim();
        if (company) setOrganization(company);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const today = new Date().toLocaleDateString('pt-BR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-border bg-surface p-5 shadow-card sm:p-6">
        <p className="text-sm capitalize text-muted">{today}</p>
        <h1 className="mt-1 text-3xl font-semibold tracking-[-0.04em]">
          {firstName ? `Olá, ${firstName}.` : 'Olá.'} Em que vamos trabalhar hoje?
        </h1>
        <p className="mt-2 text-sm text-muted">
          {organization ?? 'Esta empresa'}
          {data ? ' · consulta concluída' : error ? ' · consulta indisponível' : ' · consultando'}
        </p>
        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
          {modules.map((module) => (
            <Link
              key={module.href}
              href={module.href}
              className="flex min-h-28 flex-col justify-between rounded-xl border border-border bg-surface p-4 shadow-sm transition-all hover:-translate-y-0.5 hover:border-primary"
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
            <Card className="p-4">
              <MetricHead icon={IconCreditCard} label="Receita confirmada" />
              <p className="mt-4 text-3xl font-semibold tracking-[-0.04em] text-primary">
                {formatCurrency(data.revenue)}
              </p>
              <p className="mt-2 text-xs text-muted">Soma dos pedidos confirmados.</p>
            </Card>
            <Card className="p-4">
              <MetricHead icon={IconShoppingCart} label="Pedidos confirmados" />
              <p className="mt-4 text-3xl font-semibold tracking-[-0.04em]">
                {formatNumber(data.orders)}
              </p>
              <p className="mt-2 text-xs text-muted">Todos os pedidos confirmados.</p>
            </Card>
            <Card className="p-4">
              <MetricHead icon={IconBoxMultiple} label="Estoque" />
              <p className="mt-4 text-3xl font-semibold tracking-[-0.04em]">
                {formatNumber(data.stockQuantity)}
              </p>
              <p className="mt-2 text-xs text-muted">
                {data.reservedStockQuantity !== undefined
                  ? `Reservado ${formatNumber(data.reservedStockQuantity)}`
                  : 'Quantidade física'}
                {data.products !== null ? ` · ${formatNumber(data.products)} produtos ativos` : ''}
              </p>
            </Card>
            <Card className="p-4">
              <MetricHead icon={IconUsers} label="Clientes e fornecedores" />
              <p className="mt-4 text-3xl font-semibold tracking-[-0.04em]">
                {formatNumber(data.customers)}
              </p>
              <p className="mt-2 text-xs text-muted">
                Clientes
                {data.suppliers !== undefined
                  ? ` · ${formatNumber(data.suppliers)} fornecedores`
                  : ''}
              </p>
            </Card>
            <AlertsCard data={data} />
          </div>
          {auditAccess.allowed && audit.loading && !audit.data ? (
            <LoadingState compact label="Carregando eventos..." />
          ) : null}
          {audit.error ? <ErrorState message={audit.error} onRetry={audit.reload} /> : null}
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
                {audit.data.items.map((event) => (
                  <AuditRow key={event.id} event={event} />
                ))}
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

function MetricHead({
  icon: Icon,
  label,
  attention,
}: {
  icon: typeof IconUsers;
  label: string;
  attention?: boolean;
}): React.ReactNode {
  return (
    <div className="flex items-center gap-2">
      <span
        className={
          attention
            ? 'grid size-8 place-items-center rounded-lg bg-warning-soft text-warning'
            : 'grid size-8 place-items-center rounded-lg bg-primary-soft text-primary'
        }
      >
        <Icon className="size-4" aria-hidden="true" />
      </span>
      <p className="text-xs font-medium text-muted">{label}</p>
    </div>
  );
}

function AlertsCard({ data }: { data: DashboardView }): React.ReactNode {
  const lines = [
    data.openReturns !== undefined
      ? { label: 'Devoluções em aberto', value: data.openReturns, href: '/devolucoes' }
      : null,
    data.openPurchaseOrders !== undefined
      ? { label: 'Compras em aberto', value: data.openPurchaseOrders, href: '/compras' }
      : null,
    data.openTransfers !== undefined
      ? {
          label: 'Transferências em aberto',
          value: data.openTransfers,
          href: '/estoque/transferencias',
        }
      : null,
  ].filter((line): line is { label: string; value: number; href: string } => line !== null);
  const total = lines.reduce((sum, line) => sum + line.value, 0);

  return (
    <Card className="p-4">
      <MetricHead icon={IconArrowBackUp} label="Alertas pendentes" attention={total > 0} />
      <p className="mt-4 text-3xl font-semibold tracking-[-0.04em]">{formatNumber(total)}</p>
      {lines.length ? (
        <ul className="mt-2 space-y-1 text-xs text-muted">
          {lines.map((line) => (
            <li key={line.href}>
              <Link href={line.href} className="hover:text-primary hover:underline">
                {line.label}: {formatNumber(line.value)}
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-xs text-muted">Nenhum alerta informado pela base.</p>
      )}
    </Card>
  );
}

function AuditRow({ event }: { event: AuditEventView }): React.ReactNode {
  const described = describeAuditEvent(event);
  const visual = eventVisual(event.action, event.entityType);
  const Icon = visual.icon;
  return (
    <li className="flex items-start gap-3 py-3">
      <span className={cn('mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg', visual.tone)}>
        <Icon className="size-4" aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{described.title}</p>
        <p className="text-xs text-muted">
          {event.actorEmail ?? 'Sistema'}
          {described.detail ? ` · ${described.detail}` : ''}
        </p>
      </div>
      <p className="shrink-0 text-xs text-muted">{formatDate(event.createdAt)}</p>
    </li>
  );
}

function eventVisual(action: string, entityType: string): {
  icon: typeof IconNotes;
  tone: string;
} {
  const key = `${action} ${entityType}`;
  if (key.includes('fiscal')) {
    return { icon: IconReceipt, tone: 'bg-primary-soft text-primary' };
  }
  if (key.includes('return')) {
    return { icon: IconArrowBackUp, tone: 'bg-warning-soft text-warning' };
  }
  if (key.includes('organization_role') || action.startsWith('user.')) {
    return { icon: IconShield, tone: 'bg-primary-soft text-primary' };
  }
  if (key.includes('sales_order') || action.startsWith('sales_order.')) {
    return { icon: IconShoppingCart, tone: 'bg-success-soft text-success' };
  }
  if (key.includes('purchase_order')) {
    return { icon: IconBasket, tone: 'bg-warning-soft text-warning' };
  }
  if (key.includes('inventory') || key.includes('warehouse')) {
    return { icon: IconBoxMultiple, tone: 'bg-primary-soft text-primary' };
  }
  if (key.includes('transfer')) {
    return { icon: IconArrowsLeftRight, tone: 'bg-primary-soft text-primary' };
  }
  if (key.includes('supplier')) {
    return { icon: IconTruck, tone: 'bg-warning-soft text-warning' };
  }
  return { icon: IconNotes, tone: 'bg-surface-subtle text-muted' };
}
