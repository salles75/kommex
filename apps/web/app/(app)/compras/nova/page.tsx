'use client';

import { ArrowLeft, Plus, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useMemo, useState } from 'react';

import { Button } from '@/components/ui/button';
import { ErrorState, InlineAlert, LoadingState } from '@/components/ui/feedback';
import { Field, Input, Select, Textarea } from '@/components/ui/fields';
import { Card, PageHeader } from '@/components/ui/page';
import { apiFetch, normalizeProducts, normalizeSuppliers, normalizeWarehouses } from '@/lib/api';
import { formatCurrency } from '@/lib/format';
import {
  buildPurchaseOrderPayload,
  calculatePurchaseEstimate,
  hasDuplicateProducts,
  type PurchaseDraftItem,
} from '@/lib/purchase-utils';
import type { ProductView, SupplierView, WarehouseView } from '@/lib/types';
import { useResource } from '@/lib/use-resource';

interface PurchaseDependencies {
  suppliers: SupplierView[];
  products: ProductView[];
  warehouses: WarehouseView[];
}

interface EditableItem extends PurchaseDraftItem {
  key: number;
  search: string;
}

export default function NewPurchasePage(): React.ReactNode {
  const router = useRouter();
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [items, setItems] = useState<EditableItem[]>([
    { key: 1, productId: '', quantity: '1', unitCost: '', search: '' },
  ]);
  const [nextKey, setNextKey] = useState(2);
  const [supplierId, setSupplierId] = useState('');
  const [supplierSearch, setSupplierSearch] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const loader = useCallback(async (): Promise<PurchaseDependencies> => {
    const [suppliersPayload, productsPayload, warehousesPayload] = await Promise.all([
      apiFetch('suppliers'),
      apiFetch('products'),
      apiFetch('inventory/warehouses'),
    ]);
    return {
      suppliers: normalizeSuppliers(suppliersPayload).filter(
        (supplier) => supplier.status === 'ACTIVE',
      ),
      products: normalizeProducts(productsPayload).filter(
        (product) => product.status === 'ACTIVE' && product.kind === 'PRODUCT',
      ),
      warehouses: normalizeWarehouses(warehousesPayload).filter((warehouse) => warehouse.active),
    };
  }, []);
  const { data, error, loading, reload } = useResource(loader);
  const warehouses = data?.warehouses ?? [];
  const visibleSuppliers = useMemo(() => {
    const term = supplierSearch.trim().toLocaleLowerCase('pt-BR');
    return (data?.suppliers ?? []).filter(
      (supplier) =>
        !term ||
        [supplier.name, supplier.tradeName, supplier.document, supplier.code]
          .filter(Boolean)
          .some((value) => value?.toLocaleLowerCase('pt-BR').includes(term)),
    );
  }, [data, supplierSearch]);
  const duplicateProducts = hasDuplicateProducts(items);
  const estimatedTotal = calculatePurchaseEstimate(items);

  function updateItem(key: number, patch: Partial<EditableItem>) {
    setItems((current) => current.map((item) => (item.key === key ? { ...item, ...patch } : item)));
  }

  function selectProduct(item: EditableItem, productId: string) {
    const product = data?.products.find((candidate) => candidate.id === productId);
    updateItem(item.key, {
      productId,
      unitCost:
        item.unitCost || product?.costPrice == null ? item.unitCost : String(product.costPrice),
    });
  }

  function addItem() {
    setItems((current) => [
      ...current,
      { key: nextKey, productId: '', quantity: '1', unitCost: '', search: '' },
    ]);
    setNextKey((value) => value + 1);
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setSubmitError(null);
    try {
      const input = buildPurchaseOrderPayload({
        supplierId,
        warehouseId,
        idempotencyKey,
        notes,
        items,
      });
      await apiFetch('purchases/orders', {
        method: 'POST',
        body: JSON.stringify(input),
      });
      router.push('/compras');
      router.refresh();
    } catch (caught) {
      setSubmitError(caught instanceof Error ? caught.message : 'Não foi possível criar a compra.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Nova compra"
        description="Crie o pedido como rascunho para revisão e aprovação posterior."
        actions={
          <Button variant="secondary" asChild>
            <Link href="/compras">
              <ArrowLeft className="size-4" />
              Voltar
            </Link>
          </Button>
        }
      />

      {loading ? <LoadingState label="Carregando dados da compra..." /> : null}
      {error ? <ErrorState message={error} onRetry={reload} /> : null}
      {data ? (
        <form onSubmit={submit} noValidate>
          <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
            <div className="min-w-0 space-y-6">
              <Card className="p-5 sm:p-6">
                <h2 className="text-lg font-semibold">Dados principais</h2>
                <div className="mt-5 grid gap-5 sm:grid-cols-2">
                  <Field id="purchase-supplier" label="Fornecedor ativo" required>
                    <Input
                      id="purchase-supplier-search"
                      type="search"
                      className="mb-2"
                      placeholder="Buscar por nome, código ou documento"
                      value={supplierSearch}
                      onChange={(event) => setSupplierSearch(event.target.value)}
                      aria-label="Buscar fornecedor ativo"
                    />
                    <Select
                      id="purchase-supplier"
                      value={supplierId}
                      onChange={(event) => setSupplierId(event.target.value)}
                      required
                    >
                      <option value="">Selecione um fornecedor</option>
                      {visibleSuppliers.map((supplier) => (
                        <option key={supplier.id} value={supplier.id}>
                          {supplier.name}
                          {supplier.document ? ` — ${supplier.document}` : ''}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field id="purchase-warehouse" label="Depósito" required>
                    <Select
                      id="purchase-warehouse"
                      value={warehouseId}
                      onChange={(event) => setWarehouseId(event.target.value)}
                      required
                    >
                      <option value="">Selecione um depósito</option>
                      {warehouses.map((warehouse) => (
                        <option key={warehouse.id} value={warehouse.id}>
                          {warehouse.name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <div className="sm:col-span-2">
                    <Field id="purchase-notes" label="Observações">
                      <Textarea
                        id="purchase-notes"
                        value={notes}
                        onChange={(event) => setNotes(event.target.value)}
                        placeholder="Condições, referência ou instruções internas"
                      />
                    </Field>
                  </div>
                </div>
              </Card>

              <Card>
                <div className="flex items-center justify-between gap-3 border-b p-5 sm:px-6">
                  <div>
                    <h2 className="text-lg font-semibold">Itens</h2>
                    <p className="mt-1 text-sm text-muted">
                      Informe produto, quantidade e custo unitário.
                    </p>
                  </div>
                  <Button type="button" variant="secondary" onClick={addItem}>
                    <Plus className="size-4" />
                    <span className="hidden sm:inline">Adicionar item</span>
                  </Button>
                </div>
                {duplicateProducts ? (
                  <div className="p-4 pb-0 sm:px-6">
                    <InlineAlert>
                      O mesmo produto não pode aparecer em mais de uma linha.
                    </InlineAlert>
                  </div>
                ) : null}
                <div className="divide-y">
                  {items.map((item, index) => {
                    const lineTotal =
                      (Number(item.quantity.replace(',', '.')) || 0) *
                      (Number(item.unitCost.replace(',', '.')) || 0);
                    return (
                      <div
                        key={item.key}
                        className="grid min-w-0 gap-4 p-5 md:grid-cols-2 lg:grid-cols-[minmax(13rem,1fr)_8rem_10rem_9rem_auto] lg:items-end sm:px-6"
                      >
                        <Field
                          id={`purchase-product-${item.key}`}
                          label={`Produto ${index + 1}`}
                          required
                        >
                          <Input
                            id={`purchase-product-search-${item.key}`}
                            type="search"
                            className="mb-2"
                            placeholder="Buscar por nome ou SKU"
                            value={item.search}
                            onChange={(event) =>
                              updateItem(item.key, { search: event.target.value })
                            }
                            aria-label={`Buscar produto da linha ${index + 1}`}
                          />
                          <Select
                            id={`purchase-product-${item.key}`}
                            value={item.productId}
                            onChange={(event) => selectProduct(item, event.target.value)}
                            required
                          >
                            <option value="">Selecione um produto</option>
                            {filterProducts(data.products, item, items).map((product) => (
                              <option key={product.id} value={product.id}>
                                {product.name}
                                {product.sku ? ` — ${product.sku}` : ''}
                              </option>
                            ))}
                          </Select>
                        </Field>
                        <Field id={`purchase-quantity-${item.key}`} label="Quantidade" required>
                          <Input
                            id={`purchase-quantity-${item.key}`}
                            type="number"
                            min="0.001"
                            step="0.001"
                            inputMode="decimal"
                            value={item.quantity}
                            onChange={(event) =>
                              updateItem(item.key, { quantity: event.target.value })
                            }
                            required
                          />
                        </Field>
                        <Field id={`purchase-cost-${item.key}`} label="Custo unitário" required>
                          <Input
                            id={`purchase-cost-${item.key}`}
                            type="number"
                            min="0"
                            step="0.01"
                            inputMode="decimal"
                            value={item.unitCost}
                            onChange={(event) =>
                              updateItem(item.key, { unitCost: event.target.value })
                            }
                            required
                          />
                        </Field>
                        <div>
                          <p className="text-sm font-medium">Subtotal estimado</p>
                          <p className="mt-3 min-h-11 py-2 text-sm font-semibold">
                            {formatCurrency(lineTotal)}
                          </p>
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          className="px-3 text-danger md:justify-self-end"
                          aria-label={`Remover produto ${index + 1}`}
                          disabled={items.length === 1}
                          onClick={() =>
                            setItems((current) =>
                              current.filter((candidate) => candidate.key !== item.key),
                            )
                          }
                        >
                          <Trash2 className="size-4" />
                        </Button>
                      </div>
                    );
                  })}
                </div>
              </Card>
            </div>

            <Card className="h-fit p-5 sm:p-6">
              <h2 className="text-lg font-semibold">Resumo do pedido</h2>
              <p className="mt-2 text-sm leading-relaxed text-muted">
                O pedido será criado como rascunho e não movimentará estoque nesta etapa.
              </p>
              <div className="mt-5 rounded-lg bg-surface-subtle p-4">
                <p className="text-xs font-medium uppercase tracking-wide text-muted">
                  Total estimado
                </p>
                <p className="mt-1 text-2xl font-semibold">{formatCurrency(estimatedTotal)}</p>
                <p className="mt-2 text-xs leading-relaxed text-muted">
                  Cálculo apenas informativo. A API é a autoridade para valores e total persistido.
                </p>
              </div>
              {submitError ? (
                <div className="mt-5">
                  <InlineAlert>{submitError}</InlineAlert>
                </div>
              ) : null}
              {!data.suppliers.length || !data.products.length ? (
                <div className="mt-5">
                  <InlineAlert>
                    Cadastre ao menos um fornecedor ativo e um produto ativo antes de criar a
                    compra.
                  </InlineAlert>
                </div>
              ) : null}
              {!warehouses.length ? (
                <div className="mt-5">
                  <InlineAlert>
                    Nenhum depósito ativo foi encontrado para esta organização.
                  </InlineAlert>
                </div>
              ) : null}
              <Button
                className="mt-6 w-full"
                type="submit"
                disabled={
                  submitting ||
                  duplicateProducts ||
                  !data.suppliers.length ||
                  !data.products.length ||
                  !warehouses.length
                }
              >
                {submitting ? 'Criando compra...' : 'Criar compra'}
              </Button>
            </Card>
          </div>
        </form>
      ) : null}
    </div>
  );
}

function filterProducts(
  products: ProductView[],
  item: EditableItem,
  items: EditableItem[],
): ProductView[] {
  const term = item.search.trim().toLocaleLowerCase('pt-BR');
  const selectedByOtherRows = new Set(
    items.filter((candidate) => candidate.key !== item.key).map((candidate) => candidate.productId),
  );
  return products.filter(
    (product) =>
      !selectedByOtherRows.has(product.id) &&
      (!term ||
        [product.name, product.sku, product.barcode]
          .filter(Boolean)
          .some((value) => value?.toLocaleLowerCase('pt-BR').includes(term))),
  );
}
