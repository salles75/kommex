'use client';

import { Eye, Plus, Search } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useMemo, useState } from 'react';

import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/feedback';
import { Input, Select } from '@/components/ui/fields';
import { Badge, Card, PageHeader, StickyPageLayout } from '@/components/ui/page';
import { apiFetch, normalizePurchaseReturns, normalizeSalesReturns } from '@/lib/api';
import { formatCurrency, formatDate, humanizeStatus } from '@/lib/format';
import type { ReturnView } from '@/lib/types';
import { useResource } from '@/lib/use-resource';

function tone(status: string): 'neutral' | 'success' | 'warning' | 'danger' {
  if (status === 'CONFIRMED') return 'success';
  if (status === 'CANCELED') return 'danger';
  return 'warning';
}

export default function ReturnsPage(): React.ReactNode {
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState('ALL');
  const [status, setStatus] = useState('ALL');
  const loader = useCallback(async (): Promise<ReturnView[]> => {
    const [sales, purchases] = await Promise.all([
      normalizeSalesReturns(await apiFetch('sales/returns')),
      normalizePurchaseReturns(await apiFetch('purchases/returns')),
    ]);
    return [...sales, ...purchases].sort((left, right) =>
      (right.createdAt ?? '').localeCompare(left.createdAt ?? ''),
    );
  }, []);
  const { data, error, loading, reload } = useResource(loader);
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
          description="Devolva itens de vendas confirmadas ou de compras recebidas. A API valida quantidade restante e estoque."
          actions={
            <Button asChild>
              <Link href="/devolucoes/nova">
                <Plus className="size-4" />
                Nova devolução
              </Link>
            </Button>
          }
        />
      }
      toolbar={
        <Card>
          <div className="flex flex-wrap items-center gap-2 p-2.5 sm:p-3 md:flex-nowrap">
            <div className="relative min-w-0 flex-1 max-w-md">
              <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
              <Input
                type="search"
                className="pl-9"
                placeholder="Buscar: número ou depósito"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>
            <Select
              value={kind}
              onChange={(event) => setKind(event.target.value)}
              className="w-32 shrink-0"
            >
              <option value="ALL">Todos os tipos</option>
              <option value="SALE">Vendas</option>
              <option value="PURCHASE">Compras</option>
            </Select>
            <Select
              value={status}
              onChange={(event) => setStatus(event.target.value)}
              className="w-32 shrink-0"
            >
              <option value="ALL">Todas</option>
              <option value="DRAFT">Rascunho</option>
              <option value="CONFIRMED">Confirmada</option>
              <option value="CANCELED">Cancelada</option>
            </Select>
            <p className="shrink-0 text-sm text-muted">{filtered.length} registros</p>
          </div>
        </Card>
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
                <Badge tone={tone(doc.status)}>{humanizeStatus(doc.status)}</Badge>
                <Button variant="ghost" asChild className="min-h-9 px-3">
                  <Link href={href}>
                    <Eye className="size-4" />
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
