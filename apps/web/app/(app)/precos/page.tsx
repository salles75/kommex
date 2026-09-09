'use client';

import { Eye, Plus, Search } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useMemo, useState } from 'react';

import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/feedback';
import { Input, Select } from '@/components/ui/fields';
import { Badge, Card, PageHeader } from '@/components/ui/page';
import { apiFetch, normalizePriceLists } from '@/lib/api';
import { formatDate, humanizeStatus } from '@/lib/format';
import { useResource } from '@/lib/use-resource';

export default function PriceListsPage(): React.ReactNode {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('ALL');
  const loader = useCallback(async () => normalizePriceLists(await apiFetch('pricing/lists')), []);
  const { data, error, loading, reload } = useResource(loader);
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
    <div className="space-y-6">
      <PageHeader
        title="Listas de preço"
        description="Cadastre tabelas de varejo, atacado ou promoção e atribua-as aos clientes."
        actions={
          <Button asChild>
            <Link href="/precos/novo">
              <Plus className="size-4" />
              Nova lista
            </Link>
          </Button>
        }
      />
      <Card>
        <div className="grid gap-3 border-b p-4 sm:p-5 lg:grid-cols-[minmax(16rem,1fr)_14rem_auto] lg:items-end">
          <div>
            <label htmlFor="price-search" className="mb-1.5 block text-sm font-medium">
              Buscar
            </label>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
              <Input
                id="price-search"
                type="search"
                className="pl-9"
                placeholder="Nome ou código"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>
          </div>
          <div>
            <label htmlFor="price-status" className="mb-1.5 block text-sm font-medium">
              Situação
            </label>
            <Select
              id="price-status"
              value={status}
              onChange={(event) => setStatus(event.target.value)}
            >
              <option value="ALL">Todas</option>
              <option value="ACTIVE">Ativas</option>
              <option value="INACTIVE">Inativas</option>
            </Select>
          </div>
          <p className="pb-2 text-sm text-muted">
            {filtered.length} {filtered.length === 1 ? 'lista' : 'listas'}
          </p>
        </div>
        {loading ? <LoadingState label="Carregando listas de preço..." /> : null}
        {error ? <ErrorState message={error} onRetry={reload} /> : null}
        {data && !data.length ? (
          <EmptyState
            title="Nenhuma lista cadastrada"
            message="Crie a primeira tabela de preços da organização."
            action={
              <Button asChild>
                <Link href="/precos/novo">
                  <Plus className="size-4" />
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
                  <Badge tone={list.status === 'ACTIVE' ? 'success' : 'neutral'}>
                    {humanizeStatus(list.status)}
                  </Badge>
                  <Button variant="ghost" asChild className="min-h-9 px-3">
                    <Link href={`/precos/${list.id}`}>
                      <Eye className="size-4" />
                      Detalhes
                    </Link>
                  </Button>
                </div>
              </article>
            ))}
          </div>
        ) : null}
      </Card>
    </div>
  );
}
