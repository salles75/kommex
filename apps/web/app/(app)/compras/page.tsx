'use client';

import { IconCircleCheck, IconClockHour3, IconEye, IconFileUpload, IconPackageExport, IconPlus, IconCreditCard } from '@tabler/icons-react';
import Link from 'next/link';
import { useCallback, useMemo, useState } from 'react';

import { Button } from '@/components/ui/button';
import { CountLabel, EmptyState, ErrorState, LoadingState } from '@/components/ui/feedback';
import { ListToolbar } from '@/components/ui/list-toolbar';
import { Badge, Card, PageHeader, StickyPageLayout } from '@/components/ui/page';
import { useRenderWindow } from '@/components/ui/render-window';
import { usePermission } from '@/lib/access';
import { formatCurrency, formatDate, humanizeStatus } from '@/lib/format';
import { loadPurchaseOrders, purchaseResource } from '@/lib/screen-data';
import type { PurchaseOrderStatus, PurchaseOrderView } from '@/lib/types';
import { useResource } from '@/lib/use-resource';

export default function PurchasesPage(): React.ReactNode {
  const importNfe = usePermission('purchases.nfe.import');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('ALL');
  const loader = useCallback(() => loadPurchaseOrders(), []);
  const { data, error, loading, reload } = useResource(loader, purchaseResource);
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
  const { visible, sentinel } = useRenderWindow(filtered);

  return (
    <StickyPageLayout
      header={
        <PageHeader
          title="Compras"
          description="A entrada no estoque usa a nota do fornecedor. A nota de entrada da empresa é gerada depois, na compra recebida."
          actions={
            <>
              {importNfe.allowed ? (
              <Button variant="secondary" asChild>
                <Link href="/compras/importar-nfe">
                  <IconFileUpload className="size-4" />
                  Importar NF-e
                </Link>
              </Button>
              ) : null}
              <Button asChild>
                <Link href="/compras/nova">
                  <IconPlus className="size-4" />
                  Nova compra
                </Link>
              </Button>
            </>
          }
        />
      }
      toolbar={
        <ListToolbar
          searchId="purchase-search"
          searchPlaceholder="Buscar: número, fornecedor, depósito"
          searchValue={search}
          onSearchChange={setSearch}
          filters={[
            {
              id: 'purchase-status-filter',
              value: status,
              onChange: setStatus,
              options: [
                { value: 'ALL', label: 'Todos' },
                { value: 'DRAFT', label: 'Rascunho' },
                { value: 'APPROVED', label: 'Aprovada' },
                { value: 'RECEIVED', label: 'Recebida' },
                { value: 'CANCELED', label: 'Cancelada' },
              ],
            },
          ]}
          count={<CountLabel loading={loading} value={filtered.length} singular="compra" plural="compras" />}
        />
      }
    >
      <>
        {data ? (
          <div className="mb-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <PurchaseMetric
              label="Rascunhos"
              value={String(countStatus(data, 'DRAFT'))}
              icon={IconClockHour3}
            />
            <PurchaseMetric
              label="Aprovadas"
              value={String(countStatus(data, 'APPROVED'))}
              icon={IconCircleCheck}
            />
            <PurchaseMetric
              label="Recebidas"
              value={String(countStatus(data, 'RECEIVED'))}
              icon={IconPackageExport}
            />
            <PurchaseMetric
              label="Valor dos pedidos carregados"
              value={formatCurrency(data.reduce((sum, order) => sum + order.total, 0))}
              icon={IconCreditCard}
            />
          </div>
        ) : null}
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
                  <IconPlus className="size-4" />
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
              {visible.map((order) => (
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
                        <IconEye className="size-4" />
                        Detalhes
                      </Link>
                    </Button>
                  </div>
                </article>
              ))}
            </div>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[880px] text-left text-sm">
                <thead className="sticky top-0 z-10 bg-surface-subtle text-xs uppercase tracking-wide text-muted">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Compra</th>
                    <th className="px-3 py-2 font-semibold">Fornecedor</th>
                    <th className="px-3 py-2 font-semibold">Depósito</th>
                    <th className="px-3 py-2 font-semibold">Total</th>
                    <th className="px-3 py-2 font-semibold">Status</th>
                    <th className="px-3 py-2 text-right font-semibold">Ação</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {visible.map((order) => (
                    <tr key={order.id} className="hover:bg-surface-subtle">
                      <td className="px-3 py-2">
                        <Link
                          href={`/compras/${encodeURIComponent(order.id)}`}
                          className="font-medium hover:text-primary"
                        >
                          #{order.number}
                        </Link>
                        <p className="mt-0.5 text-xs text-muted">{formatDate(order.createdAt)}</p>
                      </td>
                      <td className="px-3 py-2 font-medium">
                        {order.supplierName ?? order.supplierId}
                      </td>
                      <td className="px-3 py-2 text-muted">
                        {order.warehouseName ?? order.warehouseId}
                      </td>
                      <td className="px-3 py-2 font-semibold">{formatCurrency(order.total)}</td>
                      <td className="px-3 py-2">
                        <Badge tone={purchaseStatusTone(order.status)}>
                          {humanizeStatus(order.status)}
                        </Badge>
                      </td>
                      <td className="px-3 py-2 text-right">
                        <Button variant="ghost" asChild className="min-h-9 px-3">
                          <Link
                            href={`/compras/${encodeURIComponent(order.id)}`}
                            aria-label={`Detalhes da compra ${order.number}`}
                          >
                            <IconEye className="size-4" />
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
        {sentinel}
      </>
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
  icon: typeof IconClockHour3;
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
