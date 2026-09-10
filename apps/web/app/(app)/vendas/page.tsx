'use client';

import { CheckCircle2, Clock3, Eye, Plus, Search, ShoppingCart, WalletCards } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useMemo, useState } from 'react';

import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, InlineAlert, LoadingState } from '@/components/ui/feedback';
import { Modal } from '@/components/ui/modal';
import { Badge, Card, PageHeader, StickyPageLayout } from '@/components/ui/page';
import { Input, Select } from '@/components/ui/fields';
import { apiFetch, normalizeCustomers, normalizeOrders, normalizeWarehouses } from '@/lib/api';
import { formatCurrency, formatDate, humanizeStatus } from '@/lib/format';
import type { OrderView } from '@/lib/types';
import { useResource } from '@/lib/use-resource';

export default function SalesPage(): React.ReactNode {
  const [confirmation, setConfirmation] = useState<OrderView | null>(null);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('ALL');
  const loader = useCallback(async () => {
    const [ordersPayload, customersPayload, warehousesPayload] = await Promise.all([
      apiFetch('sales/orders'),
      apiFetch('customers'),
      apiFetch('inventory/warehouses'),
    ]);
    const customers = new Map(
      normalizeCustomers(customersPayload).map((customer) => [customer.id, customer.name]),
    );
    const warehouses = new Map(
      normalizeWarehouses(warehousesPayload).map((warehouse) => [warehouse.id, warehouse.name]),
    );
    return normalizeOrders(ordersPayload).map((order) => ({
      ...order,
      customerName:
        order.customerName ?? (order.customerId ? customers.get(order.customerId) : null) ?? null,
      warehouseName: order.warehouseName ?? warehouses.get(order.warehouseId) ?? null,
    }));
  }, []);
  const { data, error, loading, reload } = useResource(loader);
  const filtered = useMemo(
    () =>
      (data ?? []).filter((order) => {
        const term = search.trim().toLocaleLowerCase('pt-BR');
        return (
          (!term ||
            [order.number, order.customerName, order.warehouseName]
              .filter(Boolean)
              .some((value) => value?.toLocaleLowerCase('pt-BR').includes(term))) &&
          (status === 'ALL' || order.status.toUpperCase() === status)
        );
      }),
    [data, search, status],
  );
  const confirmed = data?.filter((order) => order.status.toUpperCase() === 'CONFIRMED') ?? [];
  const drafts =
    data?.filter((order) => ['DRAFT', 'PENDING'].includes(order.status.toUpperCase())) ?? [];
  const confirmedTotal = confirmed.reduce((sum, order) => sum + (order.total ?? 0), 0);

  return (
    <StickyPageLayout
      header={
        <>
          <PageHeader
            title="Vendas"
            description="Acompanhe pedidos e confirme vendas separadamente."
            actions={
              <Link
                href="/vendas/nova"
                className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary-hover"
              >
                <Plus className="size-4" />
                Nova venda
              </Link>
            }
          />
          {data?.length ? (
            <div className="grid gap-3 sm:grid-cols-3">
              <SaleMetric label="Total de vendas" value={String(data.length)} icon={ShoppingCart} />
              <SaleMetric
                label="Aguardando confirmação"
                value={String(drafts.length)}
                icon={Clock3}
                attention={drafts.length > 0}
              />
              <SaleMetric
                label="Receita confirmada"
                value={formatCurrency(confirmedTotal)}
                icon={WalletCards}
              />
            </div>
          ) : null}
        </>
      }
      toolbar={
        <Card>
          <div className="flex flex-wrap items-end gap-2 p-3 sm:p-4">
            <div className="min-w-0 flex-1" style={{ minWidth: '16rem' }}>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
                <Input
                  id="sale-search"
                  type="search"
                  className="pl-9"
                  placeholder="Buscar: número, cliente, depósito"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </div>
            </div>
            <Select
              id="sale-status"
              value={status}
              onChange={(event) => setStatus(event.target.value)}
              className="w-40"
            >
              <option value="ALL">Todos</option>
              <option value="DRAFT">Rascunho</option>
              <option value="PENDING">Pendente</option>
              <option value="CONFIRMED">Confirmada</option>
              <option value="CANCELED">Cancelada</option>
            </Select>
            <p className="min-w-fit text-sm text-muted" aria-live="polite">
              {filtered.length} {filtered.length === 1 ? 'venda' : 'vendas'}
            </p>
          </div>
        </Card>
      }
    >
      <Card>
        {loading ? <LoadingState label="Carregando vendas..." /> : null}
        {error ? <ErrorState message={error} onRetry={reload} /> : null}
        {data && !data.length ? (
          <EmptyState
            title="Nenhuma venda registrada"
            message="Crie uma venda para iniciar o fluxo comercial."
            action={
              <Button asChild>
                <Link href="/vendas/nova">
                  <Plus className="size-4" />
                  Criar venda
                </Link>
              </Button>
            }
          />
        ) : null}
        {data?.length && !filtered.length ? (
          <EmptyState
            title="Nenhuma venda encontrada"
            message="Revise a busca ou o status selecionado."
          />
        ) : null}
        {data?.length ? (
          <>
            <div className="divide-y md:hidden">
              {filtered.map((order) => (
                <article key={order.id} className="p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <Link
                        href={`/vendas/${order.id}`}
                        className="font-semibold hover:text-primary"
                      >
                        Venda #{order.number}
                      </Link>
                      <p className="mt-0.5 text-sm text-muted">
                        {order.customerName ?? 'Cliente não informado'}
                      </p>
                    </div>
                    <Badge tone={statusTone(order.status)}>{humanizeStatus(order.status)}</Badge>
                  </div>
                  <div className="mt-4 flex items-end justify-between gap-3">
                    <div>
                      <p className="text-xs text-muted">{formatDate(order.createdAt)}</p>
                      <p className="mt-1 font-semibold">{formatCurrency(order.total)}</p>
                    </div>
                    <Button variant="ghost" asChild className="min-h-9 px-3">
                      <Link href={`/vendas/${order.id}`}>
                        <Eye className="size-4" />
                        Detalhes
                      </Link>
                    </Button>
                  </div>
                </article>
              ))}
            </div>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[860px] text-left text-sm">
                <thead className="sticky top-0 bg-surface-subtle text-xs uppercase tracking-wide text-muted">
                  <tr>
                    <th className="px-5 py-3 font-semibold">Venda</th>
                    <th className="px-5 py-3 font-semibold">Cliente</th>
                    <th className="px-5 py-3 font-semibold">Depósito</th>
                    <th className="px-5 py-3 font-semibold">Total</th>
                    <th className="px-5 py-3 font-semibold">Status</th>
                    <th className="px-5 py-3 text-right font-semibold">Ação</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {filtered.map((order) => {
                    const confirmable = ['DRAFT', 'PENDING'].includes(order.status.toUpperCase());
                    return (
                      <tr key={order.id} className="hover:bg-surface-subtle">
                        <td className="px-5 py-4">
                          <Link
                            href={`/vendas/${order.id}`}
                            className="font-medium hover:text-primary"
                          >
                            #{order.number}
                          </Link>
                          <p className="mt-0.5 text-xs text-muted">{formatDate(order.createdAt)}</p>
                        </td>
                        <td className="px-5 py-4">
                          <p className="font-medium">
                            {order.customerName ?? 'Cliente não informado'}
                          </p>
                          <p className="mt-0.5 text-muted">
                            {order.items.length} {order.items.length === 1 ? 'item' : 'itens'}
                          </p>
                        </td>
                        <td className="px-5 py-4 text-muted">
                          {order.warehouseName ?? order.warehouseId}
                        </td>
                        <td className="px-5 py-4 font-semibold">{formatCurrency(order.total)}</td>
                        <td className="px-5 py-4">
                          <Badge tone={statusTone(order.status)}>
                            {humanizeStatus(order.status)}
                          </Badge>
                        </td>
                        <td className="px-5 py-4 text-right">
                          <div className="flex justify-end gap-1">
                            <Button variant="ghost" asChild className="min-h-9 px-2">
                              <Link
                                href={`/vendas/${order.id}`}
                                aria-label={`Detalhes da venda ${order.number}`}
                              >
                                <Eye className="size-4" />
                              </Link>
                            </Button>
                            {confirmable ? (
                              <Button
                                variant="secondary"
                                className="min-h-9 px-3 py-1.5"
                                onClick={() => setConfirmation(order)}
                              >
                                <CheckCircle2 className="size-4" />
                                Confirmar
                              </Button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        ) : null}
      </Card>

      <ConfirmOrder
        order={confirmation}
        onClose={() => setConfirmation(null)}
        onConfirmed={() => {
          setConfirmation(null);
          reload();
        }}
      />
    </StickyPageLayout>
  );
}

function SaleMetric({
  label,
  value,
  icon: Icon,
  attention,
}: {
  label: string;
  value: string;
  icon: typeof ShoppingCart;
  attention?: boolean;
}): React.ReactNode {
  return (
    <Card className="p-4">
      <span
        className={
          attention
            ? 'inline-flex rounded-lg bg-warning-soft p-2.5 text-warning'
            : 'inline-flex rounded-lg bg-primary-soft p-2.5 text-primary'
        }
      >
        <Icon className="size-5" />
      </span>
      <p className="mt-3 text-sm text-muted">{label}</p>
      <p className="mt-1 text-2xl font-semibold">{value}</p>
    </Card>
  );
}

function ConfirmOrder({
  order,
  onClose,
  onConfirmed,
}: {
  order: OrderView | null;
  onClose: () => void;
  onConfirmed: () => void;
}): React.ReactNode {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    if (!order) return;
    setSubmitting(true);
    setError(null);
    try {
      await apiFetch(`sales/orders/${encodeURIComponent(order.id)}/confirm`, {
        method: 'POST',
      });
      onConfirmed();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Não foi possível confirmar a venda.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open={Boolean(order)}
      title="Confirmar venda"
      description="A confirmação pode baixar o estoque e não deve ocorrer no cadastro inicial."
      onClose={onClose}
    >
      {error ? <InlineAlert>{error}</InlineAlert> : null}
      <div className="rounded-lg border bg-surface-subtle p-4">
        <div className="flex items-start gap-3">
          <ShoppingCart className="mt-0.5 size-5 text-primary" />
          <div>
            <p className="font-semibold">Venda #{order?.number}</p>
            <p className="mt-1 text-sm text-muted">
              {order?.customerName ?? 'Cliente não informado'}
            </p>
            <p className="mt-2 font-semibold">{formatCurrency(order?.total ?? null)}</p>
          </div>
        </div>
      </div>
      <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="secondary" onClick={onClose} disabled={submitting}>
          Voltar
        </Button>
        <Button onClick={confirm} disabled={submitting}>
          {submitting ? 'Confirmando...' : 'Confirmar venda'}
        </Button>
      </div>
    </Modal>
  );
}

function statusTone(status: string): 'neutral' | 'success' | 'warning' | 'danger' {
  const normalized = status.toUpperCase();
  if (normalized === 'CONFIRMED') return 'success';
  if (normalized === 'CANCELED' || normalized === 'CANCELLED') return 'danger';
  if (normalized === 'PENDING' || normalized === 'DRAFT') return 'warning';
  return 'neutral';
}
