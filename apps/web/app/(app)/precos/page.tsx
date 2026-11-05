'use client';

import { IconEye, IconPlus } from '@tabler/icons-react';
import Link from 'next/link';
import { useCallback, useMemo, useState } from 'react';

import { Button } from '@/components/ui/button';
import { CountLabel, EmptyState, ErrorState, LoadingState } from '@/components/ui/feedback';
import { ListToolbar } from '@/components/ui/list-toolbar';
import { Card, PageHeader, StickyPageLayout } from '@/components/ui/page';
import { StatusBadge } from '@/components/ui/status-badge';
import { formatDate, humanizeStatus } from '@/lib/format';
import { loadPriceLists, priceListResource } from '@/lib/screen-data';
import { useResource } from '@/lib/use-resource';

export default function PriceListsPage(): React.ReactNode {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('ALL');
  const loader = useCallback(() => loadPriceLists(), []);
  const { data, error, loading, reload } = useResource(loader, priceListResource);
  const filtered = useMemo(
    () =>
      (data ?? []).filter((list) => {
        const term = search.trim().toLocaleLowerCase('pt-BR');
        return (
          (!term ||
            [list.name, list.code]
              .filter(Boolean)
              .some((value) => value.toLocaleLowerCase('pt-BR').includes(term))) &&
          (status === 'ALL' || list.status === status)
        );
      }),
    [data, search, status],
  );

  return (
    <StickyPageLayout
      header={
        <PageHeader
          title="Listas de preço"
          description="Cadastre tabelas de varejo, atacado ou promoção e atribua-as aos clientes."
          actions={
            <Button asChild>
              <Link href="/precos/novo">
                <IconPlus className="size-4" />
                Nova lista
              </Link>
            </Button>
          }
        />
      }
      toolbar={
        <ListToolbar
          searchId="price-list-search"
          searchPlaceholder="Buscar por nome ou código"
          searchValue={search}
          onSearchChange={setSearch}
          filters={[
            {
              id: 'price-list-status',
              value: status,
              onChange: setStatus,
              options: [
                { value: 'ALL', label: 'Todas as situações' },
                { value: 'ACTIVE', label: 'Ativas' },
                { value: 'INACTIVE', label: 'Inativas' },
              ],
            },
          ]}
          count={<CountLabel loading={loading} value={filtered.length} singular="lista" plural="listas" />}
        />
      }
    >
      <Card>
        {loading ? <LoadingState label="Carregando listas de preço..." /> : null}
        {error ? <ErrorState message={error} onRetry={reload} /> : null}
        {data && !data.length ? (
          <EmptyState
            title="Nenhuma lista cadastrada"
            message="Crie a primeira tabela de preços da organização."
            action={
              <Button asChild>
                <Link href="/precos/novo">
                  <IconPlus className="size-4" />
                  Criar lista
                </Link>
              </Button>
            }
          />
        ) : null}
        {data?.length && !filtered.length ? (
          <EmptyState title="Nenhuma lista encontrada" message="Revise a busca ou a situação." />
        ) : null}
        {filtered.length ? (
          <div className="divide-y">
            {filtered.map((list) => (
              <article key={list.id} className="flex items-start justify-between gap-4 p-4 sm:px-6">
                <div>
                  <Link href={`/precos/${list.id}`} className="font-semibold hover:text-primary">
                    {list.name}
                  </Link>
                  <p className="mt-0.5 text-sm text-muted">
                    {list.code} · {humanizeStatus(list.kind)}
                    {list.isDefault ? ' · Padrão' : ''}
                  </p>
                  <p className="mt-1 text-xs text-muted">
                    Atualizada em {formatDate(list.updatedAt)}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge status={list.status} />
                  <Button variant="ghost" asChild className="min-h-9 px-3">
                    <Link href={`/precos/${list.id}`}>
                      <IconEye className="size-4" />
                      Detalhes
                    </Link>
                  </Button>
                </div>
              </article>
            ))}
          </div>
        ) : null}
      </Card>
    </StickyPageLayout>
  );
}
