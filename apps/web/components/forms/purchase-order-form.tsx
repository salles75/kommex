'use client';

import { IconArrowLeft, IconPlus } from '@tabler/icons-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useMemo, useState } from 'react';

import { CodeCapture } from '@/components/catalog/code-capture';
import { LineEditor, LineValue } from '@/components/forms/line-editor';
import { Button } from '@/components/ui/button';
import { ErrorState, InlineAlert, LoadingState } from '@/components/ui/feedback';
import { Field, Input, Select, Textarea } from '@/components/ui/fields';
import { Card, PageHeader } from '@/components/ui/page';
import { apiFetch, normalizeProducts, normalizeSuppliers, normalizeWarehouses } from '@/lib/api';
import { createIdempotencyKey } from '@/lib/idempotency';
import { formatCurrency } from '@/lib/format';
import { parseLocalizedDecimal } from '@/lib/form-utils';
import { findProductByCode } from '@/lib/product-code';
import { searchProducts } from '@/lib/product-search';
import {
  buildPurchaseOrderPayload,
  calculatePurchaseEstimate,
  hasDuplicateProducts,
  type PurchaseDraftItem,
} from '@/lib/purchase-utils';
import type { ProductView, PurchaseOrderView, SupplierView, WarehouseView } from '@/lib/types';
import { useResource } from '@/lib/use-resource';
import { describeFailure } from '@/lib/failure';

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
  return <PurchaseOrderForm />;
}

export function PurchaseOrderForm({ order }: { order?: PurchaseOrderView }): React.ReactNode {
  const router = useRouter();
  const [idempotencyKey] = useState(() => createIdempotencyKey());
  const [items, setItems] = useState<EditableItem[]>(
    order?.items.length
      ? order.items.map((item, index) => ({
          key: index + 1,
          productId: item.productId,
          quantity: String(item.quantity),
          unitCost: String(item.unitCost),
          lotCode: item.lotCode ?? '',
          expiresOn: item.expiresOn ?? '',
          search: '',
        }))
      : [{ key: 1, productId: '', quantity: '1', unitCost: '', search: '' }],
  );
  const [nextKey, setNextKey] = useState((order?.items.length ?? 1) + 1);
  const [supplierId, setSupplierId] = useState(order?.supplierId ?? '');
  const [supplierSearch, setSupplierSearch] = useState('');
  const [warehouseId, setWarehouseId] = useState(order?.warehouseId ?? '');
  const [notes, setNotes] = useState(order?.notes ?? '');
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
  const { data, error, loading, reload } = useResource(loader, {
    key: 'screen:purchase-form',
    tags: ['suppliers', 'products', 'inventory'],
  });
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

  function receiveCode(code: string) {
    const product = findProductByCode(data?.products ?? [], code);
    if (!product) {
      setSubmitError('Nenhum produto com esse código.');
      return;
    }
    setSubmitError(null);
    setItems((current) => {
      if (current.some((item) => item.productId === product.id)) return current;
      const patch = {
        productId: product.id,
        unitCost: product.costPrice == null ? '' : String(product.costPrice),
        search: '',
      };
      const empty = current.find((item) => !item.productId);
      if (empty) return current.map((item) => (item.key === empty.key ? { ...item, ...patch } : item));
      const key = current.reduce((max, item) => Math.max(max, item.key), 0) + 1;
      setNextKey(key + 1);
      return [
        ...current,
        { key, quantity: '1', lotCode: '', expiresOn: '', ...patch },
      ];
    });
  }

  function addItem() {
    setItems((current) => [
      ...current,
      { key: nextKey, productId: '', quantity: '1', unitCost: '', lotCode: '', expiresOn: '', search: '' },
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
      if (order) {
        const { idempotencyKey: _idempotencyKey, ...updateInput } = input;
        void _idempotencyKey;
        await apiFetch(`purchases/orders/${encodeURIComponent(order.id)}`, {
          method: 'PATCH',
          body: JSON.stringify(updateInput),
        });
      } else {
        await apiFetch('purchases/orders', {
          method: 'POST',
          body: JSON.stringify(input),
        });
      }
      router.push(order ? `/compras/${order.id}` : '/compras');
      router.refresh();
    } catch (caught) {
      setSubmitError(describeFailure(caught, 'Não foi possível criar a compra.'));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={order ? `Editar compra ${order.number}` : 'Nova compra'}
        description={
          order
            ? 'Revise os itens do rascunho. O estoque continua inalterado até o recebimento.'
            : 'Nasce como rascunho. O estoque e o custo do produto só mudam quando a compra é recebida.'
        }
        actions={
          <Button variant="secondary" asChild>
            <Link href={order ? `/compras/${order.id}` : '/compras'}>
              <IconArrowLeft className="size-4" />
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
                <h2 className="text-lg font-semibold">De quem compra</h2>
                <p className="mt-1 text-sm text-muted">
                  Só entram fornecedor ativo e produto físico à venda.
                </p>
                <div className="mt-5 grid gap-5 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <Field
                      id="purchase-supplier-search"
                      label="Buscar fornecedor"
                      hint="Nome, documento ou código."
                    >
                      <Input
                        id="purchase-supplier-search"
                        type="search"
                        placeholder="Digite para filtrar a lista"
                        value={supplierSearch}
                        onChange={(event) => setSupplierSearch(event.target.value)}
                      />
                    </Field>
                  </div>
                  <Field id="purchase-supplier" label="Fornecedor" required>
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
                    <h2 className="text-lg font-semibold">O que vai chegar</h2>
                    <p className="mt-1 text-sm text-muted">
                      Informe produto, quantidade e custo unitário.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <CodeCapture label="Ler código" onCode={receiveCode} />
                    <Button type="button" variant="secondary" onClick={addItem}>
                      <IconPlus className="size-4" />
                      <span className="hidden sm:inline">Adicionar item</span>
                    </Button>
                  </div>
                </div>
                {duplicateProducts ? (
                  <div className="p-4 pb-0 sm:px-6">
                    <InlineAlert>
                      O mesmo produto não pode aparecer em mais de uma linha.
                    </InlineAlert>
                  </div>
                ) : null}
                <div>
                  {items.map((item, index) => {
                    const lineTotal =
                      (parseLocalizedDecimal(item.quantity) ?? 0) *
                      (parseLocalizedDecimal(item.unitCost) ?? 0);
                    return (
                      <LineEditor
                        key={item.key}
                        columns="sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_8rem_10rem_9rem_2.75rem]"
                        removeLabel={`Remover produto ${index + 1}`}
                        removeDisabled={items.length === 1}
                        onRemove={() =>
                          setItems((current) =>
                            current.filter((candidate) => candidate.key !== item.key),
                          )
                        }
                        note={
                          <div className="grid gap-3 sm:grid-cols-2">
                            <Field id={`purchase-lot-${item.key}`} label="Lote">
                              <Input
                                id={`purchase-lot-${item.key}`}
                                value={item.lotCode ?? ''}
                                maxLength={80}
                                onChange={(event) =>
                                  updateItem(item.key, { lotCode: event.target.value })
                                }
                              />
                            </Field>
                            <Field id={`purchase-expiry-${item.key}`} label="Validade">
                              <Input
                                id={`purchase-expiry-${item.key}`}
                                type="date"
                                value={item.expiresOn ?? ''}
                                onChange={(event) =>
                                  updateItem(item.key, { expiresOn: event.target.value })
                                }
                              />
                            </Field>
                          </div>
                        }
                        filter={
                          <Field
                            id={`purchase-product-search-${item.key}`}
                            label={`Buscar produto ${index + 1}`}
                          >
                            <Input
                              id={`purchase-product-search-${item.key}`}
                              type="search"
                              placeholder="Nome ou código"
                              value={item.search}
                              onChange={(event) =>
                                updateItem(item.key, { search: event.target.value })
                              }
                            />
                          </Field>
                        }
                      >
                        <Field id={`purchase-product-${item.key}`} label="Produto" required>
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
                            className="tabular-nums"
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
                            className="tabular-nums"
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
                        <LineValue label="Subtotal estimado">{formatCurrency(lineTotal)}</LineValue>
                      </LineEditor>
                    );
                  })}
                </div>
              </Card>
            </div>

            <Card className="h-fit p-5 sm:p-6">
              <h2 className="text-lg font-semibold">
                {order ? 'Salvar compra' : 'Resumo do pedido'}
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-muted">
                O rascunho não mexe no estoque. No recebimento, a quantidade entra no depósito e o
                custo do produto vira o desta compra.
              </p>
              <div className="mt-5 rounded-lg bg-surface-subtle p-4">
                <p className="text-xs font-medium uppercase tracking-wide text-muted">
                  Total estimado
                </p>
                <p className="mt-1 text-2xl font-semibold">{formatCurrency(estimatedTotal)}</p>
                <p className="mt-2 text-xs leading-relaxed text-muted">
                  Conta da tela para conferir. O valor gravado é o da confirmação do pedido.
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
                    Falta fornecedor ou produto para montar a compra.{' '}
                    <Link href="/fornecedores/novo" className="font-semibold underline">
                      Novo fornecedor
                    </Link>
                    {' · '}
                    <Link href="/produtos/novo" className="font-semibold underline">
                      Novo produto
                    </Link>
                  </InlineAlert>
                </div>
              ) : null}
              {!warehouses.length ? (
                <div className="mt-5">
                  <InlineAlert>
                    Nenhum depósito ativo. Cadastre um em{' '}
                    <Link href="/estoque" className="font-semibold underline">
                      Estoque
                    </Link>{' '}
                    antes de criar a compra.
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
                {submitting ? 'Salvando...' : order ? 'Salvar alterações' : 'Criar compra'}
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
  const selectedByOtherRows = new Set(
    items.filter((candidate) => candidate.key !== item.key).map((candidate) => candidate.productId),
  );
  return searchProducts(
    products.filter((product) => !selectedByOtherRows.has(product.id)),
    item.search,
  );
}
