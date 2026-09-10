'use client';

import { CheckCircle2, Clock3, Eye, FileUp, PackageCheck, Plus, Search, WalletCards } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useMemo, useState } from 'react';

import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/feedback';
import { Input, Select } from '@/components/ui/fields';
import { Badge, Card, PageHeader, StickyPageLayout } from '@/components/ui/page';
import { apiFetch, normalizePurchaseOrders } from '@/lib/api';
import { formatCurrency, formatDate, humanizeStatus } from '@/lib/format';
import type { PurchaseOrderStatus, PurchaseOrderView } from '@/lib/types';
import { useResource } from '@/lib/use-resource';

export default function PurchasesPage(): React.ReactNode {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('ALL');
  const loader = useCallback(
    async () => normalizePurchaseOrders(await apiFetch('purchases/orders')),
    [],
  );
  const { data, error, loading, reload } = useResource(loader);
  const filtered = useMemo(
    () =>
      (data ?? []).filter((order) => {
        const term = search.trim().toLocaleLowerCase('pt-BR');
        return (
          (!term ||
            [order.number, order.supplierName, order.warehouseName]
              .filter(Boolean)
              .some((value) => value?.toLocaleLowerCase('pt-BR').includes(term))) &&
          (status === 'ALL' || order.status === status)
        );
      }),
    [data, search, status],
  );

  return (
    <StickyPageLayout
      header={
        <>
          <PageHeader
            title="Compras"
            description="Acompanhe pedidos, aprovações e recebimentos de estoque."
            actions={
              <>
                <Button variant="secondary" asChild>
                  <Link href="/compras/importar-nfe">
                    <FileUp className="size-4" />
                    Importar NF-e
                  </Link>
                </Button>
                <Button asChild>
                  <Link href="/compras/nova">
                    <Plus className="size-4" />
                    Nova compra
                  </Link>
                </Button>
              </>
            }
          />
          {data ? (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <PurchaseMetric
                label="Rascunhos"
                value={String(countStatus(data, 'DRAFT'))}
                icon={Clock3}
              />
              <PurchaseMetric
                label="Aprovadas"
                value={String(countStatus(data, 'APPROVED'))}
                icon={CheckCircle2}
              />
              <PurchaseMetric
                label="Recebidas"
                value={String(countStatus(data, 'RECEIVED'))}
                icon={PackageCheck}
              />
              <PurchaseMetric
                label="Valor dos pedidos carregados"
                value={formatCurrency(data.reduce((sum, order) => sum + order.total, 0))}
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
                <Search
                  className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
                  aria-hidden="true"
                />
                <Input
                  id="purchase-search"
                  type="search"
                  className="pl-9"
                  placeholder="Buscar: número, fornecedor, depósito"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </div>
            </div>
            <Select
              id="purchase-status"
              value={status}
              onChange={(event) => setStatus(event.target.value)}
              className="w-40"
            >
              <option value="ALL">Todos</option>
              <option value="DRAFT">Rascunho</option>
              <option value="APPROVED">Aprovada</option>
              <option value="RECEIVED">Recebida</option>
              <option value="CANCELED">Cancelada</option>
            </Select>
            <p className="min-w-fit text-sm text-muted" aria-live="polite">
              {filtered.length} {filtered.length === 1 ? 'compra' : 'compras'}
            </p>
          </div>
        </Card>
      }
    >
      <Card>
        {loading ? <LoadingState label="Carregando compras..." /> : null}
        {error ? <ErrorState message={error} onRetry={reload} /> : null}
        {data && !data.length ? (
          <EmptyState
            title="Nenhuma compra registrada"
            message="Crie um pedido para iniciar o fluxo de abastecimento."
            action={
              <Button asChild>
                <Link href="/compras/nova">
                  <Plus className="size-4" />
                  Criar compra
                </Link>
              </Button>
            }
          />
        ) : null}
        {data?.length && !filtered.length ? (
          <EmptyState
            title="Nenhuma compra encontrada"
            message="Revise a busca ou o status selecionado."
          />
        ) : null}
        {filtered.length ? (
          <>
            <div className="divide-y md:hidden">
              {filtered.map((order) => (
                <article key={order.id} className="p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <Link
                        href={`/compras/${encodeURIComponent(order.id)}`}
                        className="font-semibold hover:text-primary"
                      >
                        Compra #{order.number}
                      </Link>
                      <p className="mt-0.5 truncate text-sm text-muted">
                        {order.supplierName ?? order.supplierId}
                      </p>
                    </div>
                    <Badge tone={purchaseStatusTone(order.status)}>
                      {humanizeStatus(order.status)}
                    </Badge>
                  </div>
                  <div className="mt-4 flex items-end justify-between gap-3">
                    <div>
                      <p className="text-xs text-muted">{formatDate(order.createdAt)}</p>
                      <p className="mt-1 font-semibold">{formatCurrency(order.total)}</p>
                    </div>
                    <Button variant="ghost" asChild className="min-h-9 px-3">
                      <Link href={`/compras/${encodeURIComponent(order.id)}`}>
                        <Eye className="size-4" />
                        Detalhes
                      </Link>
                    </Button>
                  </div>
                </article>
              ))}
            </div>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[880px] text-left text-sm">
                <thead className="sticky top-0 bg-surface-subtle text-xs uppercase tracking-wide text-muted">
                  <tr>
                    <th className="px-5 py-3 font-semibold">Compra</th>
                    <th className="px-5 py-3 font-semibold">Fornecedor</th>
                    <th className="px-5 py-3 font-semibold">Depósito</th>
                    <th className="px-5 py-3 font-semibold">Total</th>
                    <th className="px-5 py-3 font-semibold">Status</th>
                    <th className="px-5 py-3 text-right font-semibold">Ação</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {filtered.map((order) => (
                    <tr key={order.id} className="hover:bg-surface-subtle">
                      <td className="px-5 py-4">
                        <Link
                          href={`/compras/${encodeURIComponent(order.id)}`}
                          className="font-medium hover:text-primary"
                        >
                          #{order.number}
                        </Link>
                        <p className="mt-0.5 text-xs text-muted">{formatDate(order.createdAt)}</p>
                      </td>
                      <td className="px-5 py-4 font-medium">
                        {order.supplierName ?? order.supplierId}
                      </td>
                      <td className="px-5 py-4 text-muted">
                        {order.warehouseName ?? order.warehouseId}
                      </td>
                      <td className="px-5 py-4 font-semibold">{formatCurrency(order.total)}</td>
                      <td className="px-5 py-4">
                        <Badge tone={purchaseStatusTone(order.status)}>
                          {humanizeStatus(order.status)}
                        </Badge>
                      </td>
                      <td className="px-5 py-4 text-right">
                        <Button variant="ghost" asChild className="min-h-9 px-3">
                          <Link
                            href={`/compras/${encodeURIComponent(order.id)}`}
                            aria-label={`Detalhes da compra ${order.number}`}
                          >
                            <Eye className="size-4" />
                            Detalhes
                          </Link>
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : null}
      </Card>
    </StickyPageLayout>
  );
}

function countStatus(orders: PurchaseOrderView[], status: PurchaseOrderStatus): number {
  return orders.filter((order) => order.status === status).length;
}

function PurchaseMetric({
  label,
  value,
  icon: Icon,
}: {
  label: string;
  value: string;
  icon: typeof Clock3;
}): React.ReactNode {
  return (
    <Card className="p-4">
      <span className="inline-flex rounded-lg bg-primary-soft p-2.5 text-primary">
        <Icon className="size-5" aria-hidden="true" />
      </span>
      <p className="mt-3 text-sm text-muted">{label}</p>
      <p className="mt-1 text-2xl font-semibold">{value}</p>
    </Card>
  );
}

function purchaseStatusTone(
  status: PurchaseOrderStatus,
): 'neutral' | 'success' | 'warning' | 'danger' {
  if (status === 'RECEIVED') return 'success';
  if (status === 'CANCELED') return 'danger';
  if (status === 'DRAFT' || status === 'APPROVED') return 'warning';
  return 'neutral';
}
