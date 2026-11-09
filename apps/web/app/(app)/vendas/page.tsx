'use client';

import { IconCircleCheck, IconEye, IconLayoutGrid, IconPlus, IconSearch, IconShoppingCart, IconTable } from '@tabler/icons-react';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { IssueSaleNote, saleFiscalScenario } from '@/components/fiscal/issue-sale-note';
import { Button } from '@/components/ui/button';
import { CountLabel, EmptyState, ErrorState, InlineAlert, LoadingState } from '@/components/ui/feedback';
import { Input, Select } from '@/components/ui/fields';
import { Modal } from '@/components/ui/modal';
import { Badge, Card } from '@/components/ui/page';
import { apiFetch } from '@/lib/api';
import { formatCurrency, formatDate, humanizeStatus } from '@/lib/format';
import { loadSales, salesLoadedFromCache, salesResource } from '@/lib/screen-data';
import type { OrderView } from '@/lib/types';
import { useResource } from '@/lib/use-resource';
import { useRenderWindow } from '@/components/ui/render-window';
import { describeFailure } from '@/lib/failure';

export default function SalesPage(): React.ReactNode {
  const [confirmation, setConfirmation] = useState<OrderView | null>(null);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('ALL');
  const [view, setView] = useState<'board' | 'list'>('board');
  const [showCanceled, setShowCanceled] = useState(false);
  const loader = useCallback(() => loadSales(), []);
  const { data, error, loading, reload } = useResource(loader, salesResource);
  const [offlineSales, setOfflineSales] = useState(false);
  useEffect(() => {
    if (data) setOfflineSales(salesLoadedFromCache());
  }, [data]);
  const searched = useMemo(
    () =>
      (data ?? []).filter((order) => {
        const term = search.trim().toLocaleLowerCase('pt-BR');
        return (
          !term ||
          [order.number, order.customerName, order.warehouseName]
            .filter(Boolean)
            .some((value) => value?.toLocaleLowerCase('pt-BR').includes(term))
        );
      }),
    [data, search],
  );
  const filtered = useMemo(
    () =>
      searched.filter((order) => status === 'ALL' || order.status.toUpperCase() === status),
    [searched, status],
  );
  const { visible, sentinel } = useRenderWindow(filtered);
  const canceledCount = searched.filter((order) => isCanceled(order.status)).length;
  const boardOrders = filtered.filter((order) => status !== 'ALL' || showCanceled || !isCanceled(order.status));

  return (
    <div className="flex min-h-full flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.03em]">Vendas</h1>
          <p className="mt-1 text-sm text-muted">Pedido, separação, confirmação e entrega.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-xl border border-border bg-surface p-1" role="tablist" aria-label="Visualização das vendas">
            <button
              type="button"
              role="tab"
              aria-selected={view === 'board'}
              className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold ${view === 'board' ? 'bg-primary text-on-primary' : 'text-muted'}`}
              onClick={() => setView('board')}
            >
              <IconLayoutGrid className="size-4" />
              Quadro
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={view === 'list'}
              className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold ${view === 'list' ? 'bg-primary text-on-primary' : 'text-muted'}`}
              onClick={() => setView('list')}
            >
              <IconTable className="size-4" />
              Lista
            </button>
          </div>
          <Button asChild>
            <Link href="/vendas/nova">
              <IconPlus className="size-4" />
              Novo pedido
            </Link>
          </Button>
        </div>
      </div>

      <Card>
        <div className="flex flex-wrap items-center gap-2 p-2 sm:p-2.5">
          <div className="relative min-w-0 flex-1 basis-[14rem]">
            <IconSearch className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
            <Input
              id="sale-search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Buscar número, cliente ou depósito"
              className="pl-9"
              aria-label="Buscar vendas"
            />
          </div>
          <Select
            id="sale-status"
            aria-label="Status"
            value={status}
            onChange={(event) => setStatus(event.target.value)}
            className="w-[13.5rem] max-w-full shrink-0"
          >
            <option value="ALL">Todos</option>
            <option value="DRAFT">Rascunho</option>
            <option value="PENDING">Pendente</option>
            <option value="RESERVED">Reservado</option>
            <option value="PICKING">Separando</option>
            <option value="CONFIRMED">Confirmada</option>
            <option value="SHIPPED">Enviado</option>
            <option value="CANCELED">Cancelada</option>
          </Select>
          {view === 'board' ? (
            <button
              type="button"
              className={`min-h-11 rounded-full border px-4 text-sm font-semibold ${showCanceled ? 'border-primary bg-primary text-on-primary' : 'border-border bg-surface text-muted'}`}
              onClick={() => setShowCanceled((current) => !current)}
            >
              Canceladas ({loading ? '—' : canceledCount})
            </button>
          ) : null}
          <div className="shrink-0 text-sm text-muted md:ml-auto">
            <CountLabel
              loading={loading}
              value={view === 'board' ? boardOrders.length : filtered.length}
              singular="venda"
              plural="vendas"
            />
          </div>
        </div>
      </Card>

      {loading ? <LoadingState label="Carregando vendas..." /> : null}
      {offlineSales ? (
        <p className="text-sm text-muted">A lista é a cópia salva neste navegador. Confirmar a venda continua na API.</p>
      ) : null}
      {error ? <ErrorState message={error} onRetry={reload} /> : null}
      {data && !data.length && view === 'list' ? (
        <Card>
          <EmptyState
            title="Nenhuma venda registrada"
            message="Crie um pedido para iniciar o fluxo."
            action={
              <Button asChild>
                <Link href="/vendas/nova">
                  <IconPlus className="size-4" />
                  Novo pedido
                </Link>
              </Button>
            }
          />
        </Card>
      ) : null}

      {data && view === 'board' ? (
        <div className="flex min-h-0 flex-1 gap-3 overflow-x-auto pb-2">
          {boardStages(showCanceled).map((stage) => {
            const orders = boardOrders.filter((order) => stageKey(order.status) === stage.key);
            return (
              <section
                key={stage.key}
                className="flex max-h-[calc(100dvh-16rem)] w-[min(100%,19rem)] shrink-0 flex-col rounded-2xl border border-border bg-surface-subtle/60"
              >
                <header className="sticky top-0 z-10 rounded-t-2xl border-b border-border bg-surface px-4 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold">{stage.label}</h2>
                    <Badge>{orders.length}</Badge>
                  </div>
                  <p className="mt-1 text-xs text-muted">
                    {orders.length ? formatCurrency(sumTotals(orders)) : 'Nenhum registro'}
                  </p>
                </header>
                <div className="flex min-h-40 flex-1 flex-col gap-2 overflow-y-auto p-2">
                  {orders.map((order) => (
                    <OrderCard
                      key={order.id}
                      order={order}
                      onConfirm={() => setConfirmation(order)}
                    />
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      ) : null}

      {data?.length && view === 'list' ? (
      <>
      <Card>
        {!filtered.length ? (
          <EmptyState
            title="Nenhuma venda encontrada"
            message="Revise a busca ou o status selecionado."
          />
        ) : null}
        {filtered.length ? (
          <>
            <div className="divide-y md:hidden">
              {visible.map((order) => (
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
                    <Badge tone={statusTone(order.status)}>{orderStatusLabel(order.status)}</Badge>
                  </div>
                  <div className="mt-4 flex items-end justify-between gap-3">
                    <div>
                      <p className="text-xs text-muted">{formatDate(order.createdAt)}</p>
                      <p className="mt-1 font-semibold">{formatCurrency(order.total)}</p>
                    </div>
                    <Button variant="ghost" asChild className="min-h-9 px-3">
                      <Link href={`/vendas/${order.id}`}>
                        <IconEye className="size-4" />
                        Detalhes
                      </Link>
                    </Button>
                  </div>
                </article>
              ))}
            </div>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[980px] text-left text-sm">
                <thead className="sticky top-0 z-10 bg-surface-subtle text-xs font-medium uppercase tracking-wide text-muted">
                  <tr>
                    <th className="px-3 py-2">Pedido</th>
                    <th className="px-3 py-2">Data</th>
                    <th className="px-3 py-2">Cliente</th>
                    <th className="px-3 py-2">Depósito</th>
                    <th className="px-3 py-2">Total</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2 text-right">Ação</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {visible.map((order) => {
                    const confirmable = ['DRAFT', 'PENDING'].includes(order.status.toUpperCase());
                    return (
                      <tr key={order.id} className="transition-colors hover:bg-surface-subtle">
                        <td className="px-3 py-2">
                          <Link
                            href={`/vendas/${order.id}`}
                            className="font-semibold hover:text-primary"
                          >
                            #{order.number}
                          </Link>
                        </td>
                        <td className="px-3 py-2 text-muted">{formatDate(order.createdAt)}</td>
                        <td className="px-3 py-2">
                          <p className="font-medium">
                            {order.customerName ?? 'Cliente não informado'}
                          </p>
                          <p className="mt-0.5 text-muted">
                            {order.items.length} {order.items.length === 1 ? 'item' : 'itens'}
                          </p>
                        </td>
                        <td className="px-3 py-2 text-muted">
                          {order.warehouseName ?? order.warehouseId}
                        </td>
                        <td className="px-3 py-2 font-semibold">{formatCurrency(order.total)}</td>
                        <td className="px-3 py-2">
                          <Badge tone={statusTone(order.status)}>
                            {orderStatusLabel(order.status)}
                          </Badge>
                        </td>
                        <td className="px-3 py-2 text-right">
                          <div className="flex justify-end gap-1">
                            <Button variant="ghost" asChild className="min-h-9 px-2">
                              <Link
                                href={`/vendas/${order.id}`}
                                aria-label={`Detalhes da venda ${order.number}`}
                              >
                                <IconEye className="size-4" />
                              </Link>
                            </Button>
                            {confirmable ? (
                              <Button
                                variant="secondary"
                                className="min-h-9 px-3 py-1.5"
                                onClick={() => setConfirmation(order)}
                              >
                                <IconCircleCheck className="size-4" />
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
      {sentinel}
      </>
      ) : null}

      <ConfirmOrder
        order={confirmation}
        onClose={() => setConfirmation(null)}
        onConfirmed={() => {
          setConfirmation(null);
          reload();
        }}
      />
    </div>
  );
}

const stages = [
  { key: 'draft', label: 'Pedido' },
  { key: 'pick', label: 'Separar estoque' },
  { key: 'confirmed', label: 'Confirmado' },
  { key: 'shipped', label: 'Entrega' },
  { key: 'canceled', label: 'Cancelada' },
] as const;

function boardStages(showCanceled: boolean) {
  return showCanceled ? stages : stages.filter((stage) => stage.key !== 'canceled');
}

function stageKey(status: string): (typeof stages)[number]['key'] {
  const normalized = status.toUpperCase();
  if (normalized === 'RESERVED' || normalized === 'PICKING') return 'pick';
  if (normalized === 'CONFIRMED') return 'confirmed';
  if (normalized === 'SHIPPED') return 'shipped';
  if (isCanceled(normalized)) return 'canceled';
  return 'draft';
}

function isCanceled(status: string): boolean {
  const normalized = status.toUpperCase();
  return normalized === 'CANCELED' || normalized === 'CANCELLED';
}

function sumTotals(orders: OrderView[]): number {
  return orders.reduce((sum, order) => sum + (order.total ?? 0), 0);
}

function OrderCard({
  order,
  onConfirm,
}: {
  order: OrderView;
  onConfirm: () => void;
}): React.ReactNode {
  const confirmable = ['DRAFT', 'PENDING'].includes(order.status.toUpperCase());
  return (
    <article className="rounded-xl border border-border bg-surface p-3 shadow-card transition-colors hover:border-primary/30">
      <div className="flex items-start justify-between gap-2">
        <Link href={`/vendas/${order.id}`} className="font-semibold hover:text-primary">
          #{order.number}
        </Link>
        <Badge tone={statusTone(order.status)}>{orderStatusLabel(order.status)}</Badge>
      </div>
      <p className="mt-2 text-sm text-foreground">{order.customerName ?? 'Cliente não informado'}</p>
      <p className="mt-1 text-xs text-muted">{order.warehouseName ?? 'Depósito não informado'}</p>
      <div className="mt-3 flex items-center justify-between gap-2">
        <p className="font-semibold">{formatCurrency(order.total)}</p>
        <div className="flex gap-1">
          <Button variant="ghost" asChild className="min-h-9 px-3 py-1.5">
            <Link href={`/vendas/${order.id}`}>Abrir</Link>
          </Button>
          {confirmable ? (
            <Button variant="secondary" className="min-h-9 px-3 py-1.5" onClick={onConfirm}>
              <IconCircleCheck className="size-4" />
              Confirmar
            </Button>
          ) : null}
        </div>
      </div>
    </article>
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
  const [confirmedId, setConfirmedId] = useState<string | null>(null);
  const confirmed = order != null && confirmedId === order.id;

  async function confirm() {
    if (!order) return;
    setSubmitting(true);
    setError(null);
    try {
      await apiFetch(`sales/orders/${encodeURIComponent(order.id)}/confirm`, {
        method: 'POST',
      });
      setConfirmedId(order.id);
      onConfirmed();
    } catch (caught) {
      setError(describeFailure(caught, 'Não foi possível confirmar a venda.'));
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
      footer={
        confirmed ? (
          <Button variant="secondary" onClick={onClose}>
            Fechar
          </Button>
        ) : (
          <>
            <Button variant="secondary" onClick={onClose} disabled={submitting}>
              Voltar
            </Button>
            <Button onClick={confirm} disabled={submitting}>
              {submitting ? 'Confirmando...' : 'Confirmar venda'}
            </Button>
          </>
        )
      }
    >
      {error ? <InlineAlert>{error}</InlineAlert> : null}
      {confirmed && order ? (
        <div className="mb-3 space-y-2">
          <InlineAlert tone="success">Venda confirmada.</InlineAlert>
          <IssueSaleNote
            salesOrderId={order.id}
            kind={saleFiscalScenario(order).kind}
            reason={saleFiscalScenario(order).reason}
          />
        </div>
      ) : null}
      <div className="rounded-lg border bg-surface-subtle p-4">
        <div className="flex items-start gap-3">
          <IconShoppingCart className="mt-0.5 size-5 text-primary" />
          <div>
            <p className="font-semibold">Venda #{order?.number}</p>
            <p className="mt-1 text-sm text-muted">
              {order?.customerName ?? 'Cliente não informado'}
            </p>
            <p className="mt-2 font-semibold">{formatCurrency(order?.total ?? null)}</p>
          </div>
        </div>
      </div>
    </Modal>
  );
}

function orderStatusLabel(status: string): string {
  return status.toUpperCase() === 'PICKING' ? 'Separando' : humanizeStatus(status);
}

function statusTone(status: string): 'neutral' | 'success' | 'warning' | 'danger' {
  const normalized = status.toUpperCase();
  if (normalized === 'CONFIRMED') return 'success';
  if (normalized === 'CANCELED' || normalized === 'CANCELLED') return 'danger';
  if (normalized === 'PENDING' || normalized === 'DRAFT') return 'warning';
  return 'neutral';
}
