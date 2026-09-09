'use client';

import {
  ArrowLeftRight,
  Boxes,
  Package,
  ScrollText,
  ShoppingBasket,
  ShoppingCart,
  Truck,
  Undo2,
  Users,
  WalletCards,
} from 'lucide-react';
import Link from 'next/link';
import { useCallback } from 'react';

import { ErrorState, LoadingState } from '@/components/ui/feedback';
import { Card, PageHeader } from '@/components/ui/page';
import { ApiError, apiFetch, normalizeAuditEvents, normalizeDashboard } from '@/lib/api';
import { formatCurrency, formatDate, formatNumber } from '@/lib/format';
import { useResource } from '@/lib/use-resource';

export default function DashboardPage(): React.ReactNode {
  const loader = useCallback(async () => normalizeDashboard(await apiFetch('dashboard')), []);
  const { data, error, loading, reload } = useResource(loader);
  const auditLoader = useCallback(async () => {
    try {
      return normalizeAuditEvents(await apiFetch('audit/events?limit=5'));
    } catch (caught) {
      if (caught instanceof ApiError && (caught.status === 401 || caught.status === 403)) {
        return null;
      }
      throw caught;
    }
  }, []);
  const audit = useResource(auditLoader);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard"
        description="Indicadores da operação. Crédito, desconto e estoque são decididos na API no momento da venda — não nesta tela."
        actions={
          <Link
            href="/vendas/nova"
            className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary-hover"
          >
            <ShoppingCart className="size-4" />
            Nova venda
          </Link>
        }
      />

      {loading ? <LoadingState label="Carregando indicadores..." /> : null}
      {error ? <ErrorState message={error} onRetry={reload} /> : null}
      {data ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Metric label="Clientes" value={formatNumber(data.customers)} icon={Users} />
            <Metric label="Produtos" value={formatNumber(data.products)} icon={Package} />
            <Metric
              label="Receita confirmada"
              value={formatCurrency(data.revenue)}
              icon={WalletCards}
            />
            <Metric
              label="Pedidos confirmados"
              value={formatNumber(data.orders)}
              icon={ShoppingCart}
            />
            <Metric
              label="Quantidade em estoque"
              value={formatNumber(data.stockQuantity)}
              icon={Boxes}
            />
            {data.suppliers !== undefined ? (
              <Metric label="Fornecedores" value={formatNumber(data.suppliers)} icon={Truck} />
            ) : null}
            {data.openPurchaseOrders !== undefined ? (
              <Metric
                label="Compras em aberto"
                value={formatNumber(data.openPurchaseOrders)}
                icon={ShoppingBasket}
              />
            ) : null}
            {data.reservedStockQuantity !== undefined ? (
              <Metric
                label="Estoque reservado"
                value={formatNumber(data.reservedStockQuantity)}
                icon={Boxes}
                attention={data.reservedStockQuantity > 0}
              />
            ) : null}
            {data.openTransfers !== undefined ? (
              <Metric
                label="Transferências em aberto"
                value={formatNumber(data.openTransfers)}
                icon={ArrowLeftRight}
              />
            ) : null}
            {data.openReturns !== undefined ? (
              <Metric
                label="Devoluções em aberto"
                value={formatNumber(data.openReturns)}
                icon={Undo2}
              />
            ) : null}
          </div>

          <Card className="p-5 sm:p-6">
            <h2 className="text-lg font-semibold">Acessos rápidos</h2>
            <p className="mt-1 text-sm text-muted">
              Continue as principais atividades da sua operação.
            </p>
            <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {[
                ['Cadastrar cliente', '/clientes/novo'],
                ['Cadastrar produto', '/produtos/novo'],
                ['Cadastrar fornecedor', '/fornecedores/novo'],
                ['Cadastrar lista de preço', '/precos/novo'],
                ['Criar nova compra', '/compras/nova'],
                ['Transferir estoque', '/estoque/transferencias/nova'],
                ['Registrar devolução', '/devolucoes/nova'],
                ['Movimentar estoque', '/estoque'],
                ['Consultar vendas', '/vendas'],
                ['Consultar auditoria', '/auditoria'],
              ].map(([label, href]) => (
                <Link
                  key={href}
                  href={href}
                  className="rounded-lg border bg-surface-subtle px-4 py-3 text-sm font-semibold hover:border-primary hover:text-primary"
                >
                  {label}
                </Link>
              ))}
            </div>
          </Card>
          {audit.data?.items.length ? (
            <Card className="p-5 sm:p-6">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <h2 className="text-lg font-semibold">Eventos recentes</h2>
                  <p className="mt-1 text-sm text-muted">
                    Trilha gravada pela API. Abra Auditoria para filtrar por entidade.
                  </p>
                </div>
                <Link
                  href="/auditoria"
                  className="inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-primary hover:underline"
                >
                  <ScrollText className="size-4" />
                  Ver auditoria
                </Link>
              </div>
              <ul className="mt-5 divide-y">
                {audit.data.items.map((event) => (
                  <li
                    key={event.id}
                    className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div>
                      <p className="text-sm font-medium">{event.action.replaceAll('.', ' · ')}</p>
                      <p className="text-xs text-muted">
                        {event.actorEmail ?? 'Sistema'} · {event.entityType}
                      </p>
                    </div>
                    <p className="text-xs text-muted">{formatDate(event.createdAt)}</p>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}
          {Object.values(data).every((value) => value === 0 || value === null) ? (
            <Card className="p-5 sm:p-6">
              <h2 className="text-lg font-semibold">Comece por aqui</h2>
              <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted">
                Cadastre clientes e produtos, registre o saldo inicial em Estoque e então crie sua
                primeira venda. Os indicadores serão preenchidos com os dados reais retornados pela
                API.
              </p>
            </Card>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

function Metric({
  label,
  value,
  icon: Icon,
  attention,
}: {
  label: string;
  value: string;
  icon: typeof Users;
  attention?: boolean;
}): React.ReactNode {
  return (
    <Card className="p-5">
      <div className="flex items-center justify-between gap-3">
        <span
          className={
            attention
              ? 'rounded-lg bg-warning-soft p-2.5 text-warning'
              : 'rounded-lg bg-primary-soft p-2.5 text-primary'
          }
        >
          <Icon className="size-5" />
        </span>
      </div>
      <p className="mt-5 text-sm font-medium text-muted">{label}</p>
      <p className="mt-1 text-2xl font-semibold tracking-tight">{value}</p>
    </Card>
  );
}
