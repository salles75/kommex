'use client';

import { IconEye, IconPlus, IconRoute } from '@tabler/icons-react';
import Link from 'next/link';
import { useCallback, useMemo, useState } from 'react';

import { returnStatusTone } from '@/components/returns/return-view';
import { Button } from '@/components/ui/button';
import { CountLabel, EmptyState, ErrorState, LoadingState } from '@/components/ui/feedback';
import { ListToolbar } from '@/components/ui/list-toolbar';
import { Badge, Card, PageHeader, StickyPageLayout } from '@/components/ui/page';
import { formatCurrency, formatDate, humanizeStatus } from '@/lib/format';
import { loadReturns, returnResource } from '@/lib/screen-data';
import { useResource } from '@/lib/use-resource';

export default function ReturnsPage(): React.ReactNode {
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState('ALL');
  const [status, setStatus] = useState('ALL');
  const loader = useCallback(() => loadReturns(), []);
  const { data, error, loading, reload } = useResource(loader, returnResource);
  const filtered = useMemo(
    () =>
      (data ?? []).filter((doc) => {
        const term = search.trim().toLocaleLowerCase('pt-BR');
        const label = doc.kind === 'SALE' ? 'venda' : 'compra';
        return (
          (!term ||
            [doc.number, doc.warehouseName, label]
              .filter(Boolean)
              .some((value) => value?.toLocaleLowerCase('pt-BR').includes(term))) &&
          (kind === 'ALL' || doc.kind === kind) &&
          (status === 'ALL' || doc.status === status)
        );
      }),
    [data, kind, search, status],
  );

  return (
    <StickyPageLayout
      header={
        <PageHeader
          title="Devoluções"
          description="Cliente devolve venda confirmada, ou a loja devolve compra recebida. O estoque só muda na confirmação."
          actions={
            <Button asChild>
              <Link href="/devolucoes/nova">
                <IconPlus className="size-4" />
                Nova devolução
              </Link>
            </Button>
          }
        />
      }
      toolbar={
        <ListToolbar
          searchId="return-search"
          searchPlaceholder="Buscar por código, depósito ou tipo"
          searchValue={search}
          onSearchChange={setSearch}
          filters={[
            {
              id: 'return-kind',
              value: kind,
              onChange: setKind,
              options: [
                { value: 'ALL', label: 'Venda e compra' },
                { value: 'SALE', label: 'Devolução de venda' },
                { value: 'PURCHASE', label: 'Devolução de compra' },
              ],
            },
            {
              id: 'return-status',
              value: status,
              onChange: setStatus,
              options: [
                { value: 'ALL', label: 'Todas as situações' },
                { value: 'DRAFT', label: 'Rascunhos' },
                { value: 'CONFIRMED', label: 'Confirmadas' },
                { value: 'CANCELED', label: 'Canceladas' },
              ],
            },
          ]}
          count={<CountLabel loading={loading} value={filtered.length} singular="devolução" plural="devoluções" />}
        />
      }
    >
      {loading ? <LoadingState label="Carregando devoluções..." /> : null}
      {error ? <ErrorState message={error} onRetry={reload} /> : null}
      {data && !data.length ? (
        <Card>
          <EmptyState
            title="Nenhuma devolução"
            message="Crie uma devolução a partir de uma venda confirmada ou compra recebida."
            action={
              <Button asChild>
                <Link href="/devolucoes/nova">Nova devolução</Link>
              </Button>
            }
          />
        </Card>
      ) : null}
      {data?.length && !filtered.length ? (
        <Card>
          <EmptyState title="Nenhuma devolução encontrada" message="Revise a busca ou os filtros." />
        </Card>
      ) : null}
      <div className="grid gap-3">
        {filtered.map((doc) => {
          const href =
            doc.kind === 'SALE' ? `/devolucoes/vendas/${doc.id}` : `/devolucoes/compras/${doc.id}`;
          return (
            <Card key={`${doc.kind}-${doc.id}`} className="p-4 sm:px-5">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary">
                    <IconRoute className="size-5" />
                  </span>
                  <div className="min-w-0">
                    <Link href={href} className="font-semibold hover:text-primary">
                      {doc.number}
                    </Link>
                    <p className="mt-0.5 text-sm text-muted">
                      {doc.kind === 'SALE' ? 'Devolução de venda' : 'Devolução de compra'} ·{' '}
                      {doc.warehouseName || 'Depósito'}
                    </p>
                    <p className="mt-1 text-xs text-muted">{formatDate(doc.createdAt)}</p>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-3 sm:justify-end">
                  <Badge tone={returnStatusTone(doc.status)}>{humanizeStatus(doc.status)}</Badge>
                  <p className="text-lg font-semibold tabular-nums">{formatCurrency(doc.total)}</p>
                  <Button variant="ghost" asChild className="min-h-9 px-3">
                    <Link href={href} aria-label={`Ver devolução ${doc.number}`}>
                      <IconEye className="size-4" />
                    </Link>
                  </Button>
                </div>
              </div>
            </Card>
          );
        })}
      </div>
    </StickyPageLayout>
  );
}
