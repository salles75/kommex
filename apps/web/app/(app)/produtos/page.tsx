'use client';

import { ChevronRight, Package, Plus, Search } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useMemo, useState } from 'react';

import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/feedback';
import { Input, Select } from '@/components/ui/fields';
import { Badge, Card, PageHeader } from '@/components/ui/page';
import { apiFetch, normalizeProducts } from '@/lib/api';
import { formatCurrency } from '@/lib/format';
import { useResource } from '@/lib/use-resource';

export default function ProductsPage(): React.ReactNode {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('ALL');
  const [kind, setKind] = useState('ALL');
  const loader = useCallback(async () => normalizeProducts(await apiFetch('products')), []);
  const { data, error, loading, reload } = useResource(loader);
  const filtered = useMemo(
    () =>
      (data ?? []).filter((product) => {
        const term = search.trim().toLocaleLowerCase('pt-BR');
        const matches =
          !term ||
          [
            product.name,
            product.sku,
            product.code,
            product.barcode,
            product.category,
            product.brand,
          ]
            .filter(Boolean)
            .some((value) => value?.toLocaleLowerCase('pt-BR').includes(term));
        return (
          matches &&
          (status === 'ALL' || product.status === status) &&
          (kind === 'ALL' || product.kind === kind)
        );
      }),
    [data, kind, search, status],
  );
  return (
    <div className="space-y-6">
      <PageHeader
        title="Produtos"
        description="Gerencie produtos, serviços, preços e regras de estoque."
        actions={
          <Button asChild>
            <Link href="/produtos/novo">
              <Plus className="size-4" />
              Novo produto
            </Link>
          </Button>
        }
      />
      <Card>
        <div className="grid gap-3 border-b p-4 sm:p-5 lg:grid-cols-[minmax(16rem,1fr)_14rem_14rem_auto] lg:items-end">
          <div>
            <label htmlFor="product-search" className="mb-1.5 block text-sm font-medium">
              Buscar
            </label>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
              <Input
                id="product-search"
                type="search"
                className="pl-9"
                placeholder="Nome, código, referência, SKU ou código de barras"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>
          </div>
          <div>
            <label htmlFor="product-kind-filter" className="mb-1.5 block text-sm font-medium">
              Tipo
            </label>
            <Select
              id="product-kind-filter"
              value={kind}
              onChange={(event) => setKind(event.target.value)}
            >
              <option value="ALL">Todos os tipos</option>
              <option value="PRODUCT">Produtos</option>
              <option value="SERVICE">Serviços</option>
            </Select>
          </div>
          <div>
            <label htmlFor="product-status-filter" className="mb-1.5 block text-sm font-medium">
              Status
            </label>
            <Select
              id="product-status-filter"
              value={status}
              onChange={(event) => setStatus(event.target.value)}
            >
              <option value="ALL">Todos os status</option>
              <option value="ACTIVE">Ativos</option>
              <option value="INACTIVE">Inativos</option>
            </Select>
          </div>
          <p className="pb-2 text-sm text-muted" aria-live="polite">
            {filtered.length} {filtered.length === 1 ? 'item' : 'itens'}
          </p>
        </div>
        {loading ? <LoadingState label="Carregando produtos..." /> : null}
        {error ? <ErrorState message={error} onRetry={reload} /> : null}
        {data && !data.length ? (
          <EmptyState
            title="Nenhum produto cadastrado"
            message="Cadastre itens para montar o catálogo e registrar vendas."
            action={
              <Button asChild>
                <Link href="/produtos/novo">
                  <Plus className="size-4" />
                  Cadastrar produto
                </Link>
              </Button>
            }
          />
        ) : null}
        {data?.length && !filtered.length ? (
          <EmptyState title="Nenhum resultado" message="Revise a busca ou os filtros aplicados." />
        ) : null}
        {filtered.length ? (
          <>
            <div className="divide-y md:hidden">
              {filtered.map((product) => (
                <Link
                  key={product.id}
                  href={`/produtos/${product.id}`}
                  className="flex items-start gap-3 p-4 hover:bg-surface-subtle"
                >
                  <span className="rounded-lg bg-primary-soft p-2 text-primary">
                    <Package className="size-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-start justify-between gap-2">
                      <strong className="truncate text-sm">{product.name}</strong>
                      <Badge tone={product.active ? 'success' : 'neutral'}>
                        {product.active ? 'Ativo' : 'Inativo'}
                      </Badge>
                    </span>
                    <span className="mt-1 block text-sm text-muted">
                      {product.sku ?? product.code ?? 'Código não informado'} · {product.unit}
                    </span>
                    <span className="mt-2 block font-semibold">
                      {formatCurrency(product.price)}
                    </span>
                  </span>
                  <ChevronRight className="mt-1 size-4 text-muted" />
                </Link>
              ))}
            </div>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[900px] text-left text-sm">
                <thead className="bg-surface-subtle text-xs uppercase tracking-wide text-muted">
                  <tr>
                    <th className="px-5 py-3 font-semibold">Produto</th>
                    <th className="px-5 py-3 font-semibold">Código</th>
                    <th className="px-5 py-3 font-semibold">Tipo</th>
                    <th className="px-5 py-3 font-semibold">Categoria/marca</th>
                    <th className="px-5 py-3 font-semibold">Unidade</th>
                    <th className="px-5 py-3 text-right font-semibold">Preço</th>
                    <th className="px-5 py-3 font-semibold">Status</th>
                    <th className="px-5 py-3 text-right font-semibold">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {filtered.map((product) => (
                    <tr key={product.id} className="hover:bg-surface-subtle">
                      <td className="px-5 py-4">
                        <Link
                          href={`/produtos/${product.id}`}
                          className="font-semibold hover:text-primary"
                        >
                          {product.name}
                        </Link>
                        <p className="text-muted">
                          {product.sku ?? product.code ?? 'Código não informado'}
                          {product.barcode ? ` · ${product.barcode}` : ''}
                        </p>
                      </td>
                      <td className="px-5 py-4 font-mono text-sm">
                        {product.sku ?? product.code ?? '—'}
                      </td>
                      <td className="px-5 py-4">
                        {product.kind === 'SERVICE' ? 'Serviço' : 'Produto'}
                      </td>
                      <td className="px-5 py-4">
                        <p>{product.category ?? 'Sem categoria'}</p>
                        <p className="text-muted">{product.brand ?? 'Marca não informada'}</p>
                      </td>
                      <td className="px-5 py-4">{product.unit}</td>
                      <td className="px-5 py-4 text-right font-semibold">
                        {formatCurrency(product.price)}
                      </td>
                      <td className="px-5 py-4">
                        <Badge tone={product.active ? 'success' : 'neutral'}>
                          {product.active ? 'Ativo' : 'Inativo'}
                        </Badge>
                      </td>
                      <td className="px-5 py-4 text-right">
                        <Button variant="ghost" asChild className="min-h-9 px-3">
                          <Link
                            href={`/produtos/${product.id}`}
                            aria-label={`Abrir produto ${product.name}`}
                          >
                            Detalhes
                            <ChevronRight className="size-4" />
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
    </div>
  );
}
