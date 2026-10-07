'use client';

import { IconEye, IconPlus } from '@tabler/icons-react';
import Link from 'next/link';
import { useCallback, useMemo, useState } from 'react';

import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/feedback';
import { ListToolbar } from '@/components/ui/list-toolbar';
import { Card, PageHeader, StickyPageLayout } from '@/components/ui/page';
import { StatusBadge } from '@/components/ui/status-badge';
import { formatCurrency, formatDate } from '@/lib/format';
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
          searchPlaceholder="Buscar por número, depósito ou tipo"
          searchValue={search}
          onSearchChange={setSearch}
          filters={[
            {
              id: 'return-kind',
              value: kind,
              onChange: setKind,
              options: [
                { value: 'ALL', label: 'Venda e compra' },
                { value: 'SALE', label: 'De venda' },
                { value: 'PURCHASE', label: 'De compra' },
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
          count={`${filtered.length} ${filtered.length === 1 ? 'devolução' : 'devoluções'}`}
        />
      }
    >
      <Card>
        {loading ? <LoadingState label="Carregando devoluções..." /> : null}
        {error ? <ErrorState message={error} onRetry={reload} /> : null}
        {data && !data.length ? (
          <EmptyState
            title="Nenhuma devolução"
            message="Crie uma devolução a partir de uma venda confirmada ou compra recebida."
            action={
              <Button asChild>
                <Link href="/devolucoes/nova">Nova devolução</Link>
              </Button>
            }
          />
        ) : null}
        {data?.length && !filtered.length ? (
          <EmptyState title="Nenhuma devolução encontrada" message="Revise a busca ou os filtros." />
        ) : null}
        {filtered.map((doc) => {
          const href =
            doc.kind === 'SALE' ? `/devolucoes/vendas/${doc.id}` : `/devolucoes/compras/${doc.id}`;
          return (
            <article
              key={`${doc.kind}-${doc.id}`}
              className="flex items-start justify-between gap-4 border-t p-4 sm:px-6"
            >
              <div>
                <Link href={href} className="font-semibold hover:text-primary">
                  {doc.number}
                </Link>
                <p className="mt-0.5 text-sm text-muted">
                  {doc.kind === 'SALE' ? 'Devolução de venda' : 'Devolução de compra'} ·{' '}
                  {doc.warehouseName}
                </p>
                <p className="mt-1 text-xs text-muted">{formatDate(doc.createdAt)}</p>
              </div>
              <div className="flex items-center gap-3">
                <p className="font-semibold">{formatCurrency(doc.total)}</p>
                <StatusBadge status={doc.status} />
                <Button variant="ghost" asChild className="min-h-9 px-3">
                  <Link href={href}>
                    <IconEye className="size-4" />
                  </Link>
                </Button>
              </div>
            </article>
          );
        })}
      </Card>
    </StickyPageLayout>
  );
}
