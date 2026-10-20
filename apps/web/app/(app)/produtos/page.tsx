'use client';

import { IconChevronRight, IconCopy, IconPackage, IconPlus } from '@tabler/icons-react';
import Link from 'next/link';
import { useCallback, useMemo, useState } from 'react';

import { DeleteProductButton } from '@/components/catalog/delete-product-button';
import { ProductImportPanel } from '@/components/catalog/product-import-panel';
import { Button } from '@/components/ui/button';
import { ConfirmModal } from '@/components/ui/confirm-modal';
import { EmptyState, ErrorState, InlineAlert, LoadingState } from '@/components/ui/feedback';
import { ListToolbar } from '@/components/ui/list-toolbar';
import { Badge, Card, PageHeader, StickyPageLayout } from '@/components/ui/page';
import { useRenderWindow } from '@/components/ui/render-window';
import { ApiError, apiFetch } from '@/lib/api';
import { formatCurrency } from '@/lib/format';
import { searchProducts } from '@/lib/product-search';
import { loadProducts, productResource } from '@/lib/screen-data';
import { useResource } from '@/lib/use-resource';

export default function ProductsPage(): React.ReactNode {
  const [search, setSearch] = useState('');
  const [repricing, setRepricing] = useState(false);
  const [repriceOpen, setRepriceOpen] = useState(false);
  const [repriceMessage, setRepriceMessage] = useState<string | null>(null);
  const [repriceError, setRepriceError] = useState<string | null>(null);
  const [status, setStatus] = useState('ALL');
  const [kind, setKind] = useState('ALL');
  const loader = useCallback(() => loadProducts(), []);
  const { data, error, loading, reload } = useResource(loader, productResource);
  const filtered = useMemo(
    () =>
      searchProducts(
        (data ?? []).filter(
          (product) =>
            (status === 'ALL' || product.status === status) &&
            (kind === 'ALL' || product.kind === kind),
        ),
        search,
      ),
    [data, kind, search, status],
  );
  const { visible, sentinel } = useRenderWindow(filtered);

  async function reprice() {
    setRepricing(true);
    setRepriceError(null);
    setRepriceMessage(null);
    try {
      const result = await apiFetch<{ updated: number; skipped: number }>('products/reprice', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setRepriceMessage(
        `${result.updated} produto(s) atualizado(s).${result.skipped ? ` ${result.skipped} ficaram de fora porque o preço ficaria abaixo do mínimo.` : ''}`,
      );
      setRepriceOpen(false);
      await reload();
    } catch (caught) {
      setRepriceError(caught instanceof ApiError ? caught.message : 'Não foi possível recalcular os preços.');
    } finally {
      setRepricing(false);
    }
  }

  return (
    <StickyPageLayout
      header={
        <PageHeader
          title="Produtos"
          actions={
            <>
              <ProductImportPanel
                onImported={async (message) => {
                  setRepriceError(null);
                  setRepriceMessage(message);
                  await reload();
                }}
              />
              <Button variant="secondary" disabled={repricing} onClick={() => setRepriceOpen(true)}>
                {repricing ? 'Atualizando...' : 'Atualizar pelo markup'}
              </Button>
              <Button asChild>
                <Link href="/produtos/novo">
                  <IconPlus className="size-4" />
                  Novo produto
                </Link>
              </Button>
            </>
          }
        />
      }
      toolbar={
        <ListToolbar
          searchId="product-search"
          searchPlaceholder="Buscar: nome, código, SKU, EAN"
          searchValue={search}
          onSearchChange={setSearch}
          filters={[
            {
              id: 'product-kind-filter',
              value: kind,
              onChange: setKind,
              options: [
                { value: 'ALL', label: 'Todos os tipos' },
                { value: 'PRODUCT', label: 'Produtos' },
                { value: 'SERVICE', label: 'Serviços' },
              ],
            },
            {
              id: 'product-status-filter',
              value: status,
              onChange: setStatus,
              options: [
                { value: 'ALL', label: 'Todos os status' },
                { value: 'ACTIVE', label: 'Ativos' },
                { value: 'INACTIVE', label: 'Inativos' },
              ],
            },
          ]}
          count={
            <span aria-live="polite">
              {filtered.length} {filtered.length === 1 ? 'item' : 'itens'}
            </span>
          }
        />
      }
    >
      <Card>
        {repriceError ? <InlineAlert tone="danger">{repriceError}</InlineAlert> : null}
        {repriceMessage ? <InlineAlert tone="success">{repriceMessage}</InlineAlert> : null}
        {loading ? <LoadingState label="Carregando produtos..." /> : null}
        {error ? <ErrorState message={error} onRetry={reload} /> : null}
        {data && !data.length ? (
          <EmptyState
            title="Nenhum produto cadastrado"
            message="Cadastre itens para montar o catálogo e registrar vendas."
            action={
              <Button asChild>
                <Link href="/produtos/novo">
                  <IconPlus className="size-4" />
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
              {visible.map((product) => (
                <Link
                  key={product.id}
                  href={`/produtos/${product.id}`}
                  className="flex items-start gap-3 p-4 hover:bg-surface-subtle"
                >
                  <span className="rounded-lg bg-primary-soft p-2 text-primary">
                    <IconPackage className="size-4" />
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
                  <IconChevronRight className="mt-1 size-4 text-muted" />
                </Link>
              ))}
            </div>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[900px] text-left text-sm">
                <thead className="sticky top-0 z-10 bg-surface-subtle text-xs uppercase tracking-wide text-muted">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Produto</th>
                    <th className="px-3 py-2 font-semibold">Código</th>
                    <th className="px-3 py-2 font-semibold">Tipo</th>
                    <th className="px-3 py-2 font-semibold">Categoria/marca</th>
                    <th className="px-3 py-2 font-semibold">Unidade</th>
                    <th className="px-3 py-2 text-right font-semibold">Preço</th>
                    <th className="px-3 py-2 font-semibold">Status</th>
                    <th className="px-3 py-2 text-right font-semibold">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {visible.map((product) => (
                    <tr key={product.id} className="hover:bg-surface-subtle">
                      <td className="px-3 py-2">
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
                      <td className="px-3 py-2 font-mono text-sm">
                        {product.sku ?? product.code ?? '—'}
                      </td>
                      <td className="px-3 py-2">
                        {product.kind === 'SERVICE' ? 'Serviço' : 'Produto'}
                      </td>
                      <td className="px-3 py-2">
                        <p>{product.category ?? 'Sem categoria'}</p>
                        <p className="text-muted">{product.brand ?? 'Marca não informada'}</p>
                      </td>
                      <td className="px-3 py-2">{product.unit}</td>
                      <td className="px-3 py-2 text-right font-semibold">
                        {formatCurrency(product.price)}
                      </td>
                      <td className="px-3 py-2">
                        <Badge tone={product.active ? 'success' : 'neutral'}>
                          {product.active ? 'Ativo' : 'Inativo'}
                        </Badge>
                      </td>
                      <td className="px-3 py-2 text-right">
                        <div className="flex justify-end gap-1">
                          <Button variant="ghost" asChild className="min-h-9 px-3">
                            <Link
                              href={`/produtos/novo?copiar=${encodeURIComponent(product.id)}`}
                              aria-label={`Duplicar produto ${product.name}`}
                            >
                              <IconCopy className="size-4" />
                              Duplicar
                            </Link>
                          </Button>
                          <DeleteProductButton
                            productId={product.id}
                            productName={product.name}
                            compact
                            onDeleted={reload}
                          />
                          <Button variant="ghost" asChild className="min-h-9 px-3">
                            <Link
                              href={`/produtos/${product.id}`}
                              aria-label={`Abrir produto ${product.name}`}
                            >
                              Detalhes
                              <IconChevronRight className="size-4" />
                            </Link>
                          </Button>
                        </div>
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
      <ConfirmModal
        open={repriceOpen}
        title="Atualizar preços pelo markup"
        description="Os produtos com custo e markup terão os preços de venda recalculados. Produtos cujo resultado ficaria abaixo do preço mínimo serão mantidos."
        confirmLabel="Atualizar preços"
        pendingLabel="Atualizando..."
        submitting={repricing}
        error={repriceError}
        onClose={() => setRepriceOpen(false)}
        onConfirm={reprice}
      />
    </StickyPageLayout>
  );
}
