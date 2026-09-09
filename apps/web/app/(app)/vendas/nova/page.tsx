'use client';

import { ArrowLeft, Plus, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useMemo, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/fields';
import { ErrorState, InlineAlert, LoadingState } from '@/components/ui/feedback';
import { Card, PageHeader } from '@/components/ui/page';
import {
  apiFetch,
  normalizeCustomers,
  normalizePriceList,
  normalizePriceLists,
  normalizeProducts,
  normalizeStock,
  normalizeWarehouses,
} from '@/lib/api';
import type { CreateSalesOrderRequest } from '@/lib/contract-types';
import { formatCurrency, formatNumber } from '@/lib/format';
import type {
  CustomerView,
  PriceListView,
  ProductView,
  StockView,
  WarehouseView,
} from '@/lib/types';
import { useResource } from '@/lib/use-resource';

interface SaleDependencies {
  customers: CustomerView[];
  products: ProductView[];
  stock: StockView[];
  warehouses: WarehouseView[];
  priceLists: PriceListView[];
}

interface DraftItem {
  key: number;
  productId: string;
  quantity: string;
  unitPrice: string;
  search: string;
}

export default function NewSalePage(): React.ReactNode {
  const router = useRouter();
  const [items, setItems] = useState<DraftItem[]>([
    { key: 1, productId: '', quantity: '1', unitPrice: '', search: '' },
  ]);
  const [customerSearch, setCustomerSearch] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [priceListId, setPriceListId] = useState('');
  const [nextKey, setNextKey] = useState(2);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const loader = useCallback(async (): Promise<SaleDependencies> => {
    const [customersPayload, productsPayload, stockPayload, warehousesPayload, listsPayload] =
      await Promise.all([
        apiFetch('customers'),
        apiFetch('products'),
        apiFetch('inventory/stock'),
        apiFetch('inventory/warehouses'),
        apiFetch('pricing/lists'),
      ]);
    const lists = normalizePriceLists(listsPayload).filter((list) => list.status === 'ACTIVE');
    const detailedLists = await Promise.all(
      lists.map(async (list) =>
        normalizePriceList(await apiFetch(`pricing/lists/${encodeURIComponent(list.id)}`)),
      ),
    );
    return {
      customers: normalizeCustomers(customersPayload),
      products: normalizeProducts(productsPayload),
      stock: normalizeStock(stockPayload),
      warehouses: normalizeWarehouses(warehousesPayload).filter((warehouse) => warehouse.active),
      priceLists: detailedLists,
    };
  }, []);
  const { data, error, loading, reload } = useResource(loader);
  const warehouses = data?.warehouses ?? [];
  const visibleCustomers = useMemo(() => {
    const term = customerSearch.trim().toLocaleLowerCase('pt-BR');
    return (data?.customers ?? []).filter((customer) => {
      const active = (customer.status ?? 'ACTIVE').toUpperCase() === 'ACTIVE';
      if (!active) return false;
      return (
        !term ||
        [customer.name, customer.document, customer.code]
          .filter(Boolean)
          .some((value) => value?.toLocaleLowerCase('pt-BR').includes(term))
      );
    });
  }, [customerSearch, data]);
  const estimatedTotal = useMemo(
    () =>
      items.reduce((sum, item) => {
        const product = data?.products.find((candidate) => candidate.id === item.productId);
        const listPrice = data?.priceLists
          .find((list) => list.id === priceListId)
          ?.items.find((listItem) => listItem.productId === item.productId)?.price;
        const typedPrice = Number(item.unitPrice.replace(',', '.'));
        const price =
          item.unitPrice.trim() && Number.isFinite(typedPrice)
            ? typedPrice
            : (listPrice ?? product?.price);
        const quantity = Number(item.quantity);
        return sum + (price ?? 0) * (Number.isFinite(quantity) ? quantity : 0);
      }, 0),
    [data, items, priceListId],
  );

  function updateItem(key: number, patch: Partial<DraftItem>) {
    setItems((current) => current.map((item) => (item.key === key ? { ...item, ...patch } : item)));
  }

  function addItem() {
    setItems((current) => [
      ...current,
      { key: nextKey, productId: '', quantity: '1', unitPrice: '', search: '' },
    ]);
    setNextKey((value) => value + 1);
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setSubmitError(null);
    const form = new FormData(event.currentTarget);
    const input: CreateSalesOrderRequest = {
      customerId: customerId || undefined,
      warehouseId: String(form.get('warehouseId') ?? ''),
      priceListId: priceListId || undefined,
      idempotencyKey: crypto.randomUUID(),
      items: items.map((item) => {
        const unitPrice = Number(item.unitPrice.replace(',', '.'));
        return {
          productId: item.productId,
          quantity: Number(item.quantity),
          ...(item.unitPrice.trim() && Number.isFinite(unitPrice) ? { unitPrice } : {}),
        };
      }),
    };

    try {
      await apiFetch('sales/orders', {
        method: 'POST',
        body: JSON.stringify(input),
      });
      router.push('/vendas');
      router.refresh();
    } catch (caught) {
      setSubmitError(caught instanceof Error ? caught.message : 'Não foi possível criar a venda.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Nova venda"
        description="Crie o pedido como rascunho; a confirmação ocorre na listagem."
        actions={
          <Button variant="secondary" asChild>
            <Link href="/vendas">
              <ArrowLeft className="size-4" />
              Voltar
            </Link>
          </Button>
        }
      />

      {loading ? <LoadingState label="Carregando dados da venda..." /> : null}
      {error ? <ErrorState message={error} onRetry={reload} /> : null}
      {data ? (
        <form onSubmit={submit}>
          <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
            <div className="space-y-6">
              <Card className="p-5 sm:p-6">
                <h2 className="text-lg font-semibold">Dados principais</h2>
                <div className="mt-5 grid gap-5 sm:grid-cols-2">
                  <Field id="sale-customer" label="Cliente" required>
                    <Input
                      id="sale-customer-search"
                      type="search"
                      className="mb-2"
                      placeholder="Buscar cliente"
                      value={customerSearch}
                      onChange={(event) => setCustomerSearch(event.target.value)}
                      aria-label="Buscar cliente"
                    />
                    <Select
                      id="sale-customer"
                      name="customerId"
                      required
                      value={customerId}
                      onChange={(event) => {
                        const nextCustomerId = event.target.value;
                        setCustomerId(nextCustomerId);
                        const assigned = data.customers.find(
                          (customer) => customer.id === nextCustomerId,
                        )?.priceListId;
                        if (assigned) setPriceListId(assigned);
                      }}
                    >
                      <option value="">Selecione um cliente</option>
                      {visibleCustomers.map((customer) => (
                        <option key={customer.id} value={customer.id}>
                          {customer.name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field id="sale-price-list" label="Lista de preço">
                    <Select
                      id="sale-price-list"
                      value={priceListId}
                      onChange={(event) => setPriceListId(event.target.value)}
                    >
                      <option value="">Preço do cadastro / resolução da API</option>
                      {data.priceLists.map((list) => (
                        <option key={list.id} value={list.id}>
                          {list.name}
                          {list.isDefault ? ' (padrão)' : ''}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field id="sale-warehouse" label="Depósito" required>
                    <Select
                      id="sale-warehouse"
                      name="warehouseId"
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
                </div>
              </Card>

              <Card>
                <div className="flex items-center justify-between gap-3 border-b p-5 sm:px-6">
                  <div>
                    <h2 className="text-lg font-semibold">Itens</h2>
                    <p className="mt-1 text-sm text-muted">
                      Informe os produtos, quantidades e, se precisar, um preço unitário abaixo da
                      lista. O desconto acima do teto só passa com administrador.
                    </p>
                  </div>
                  <Button type="button" variant="secondary" onClick={addItem}>
                    <Plus className="size-4" />
                    <span className="hidden sm:inline">Adicionar item</span>
                  </Button>
                </div>
                <div className="divide-y">
                  {items.map((item, index) => (
                    <div
                      key={item.key}
                      className="grid gap-4 p-5 sm:grid-cols-[minmax(0,1fr)_8rem_9rem_auto] sm:items-end sm:px-6"
                    >
                      <Field
                        id={`sale-product-${item.key}`}
                        label={`Produto ${index + 1}`}
                        required
                      >
                        <Input
                          id={`sale-product-search-${item.key}`}
                          type="search"
                          className="mb-2"
                          placeholder="Buscar produto"
                          value={item.search}
                          onChange={(event) => updateItem(item.key, { search: event.target.value })}
                          aria-label={`Buscar produto ${index + 1}`}
                        />
                        <Select
                          id={`sale-product-${item.key}`}
                          value={item.productId}
                          required
                          onChange={(event) =>
                            updateItem(item.key, {
                              productId: event.target.value,
                            })
                          }
                        >
                          <option value="">Selecione um produto</option>
                          {data.products
                            .filter((product) => {
                              const term = item.search.trim().toLocaleLowerCase('pt-BR');
                              return (
                                !term ||
                                [product.name, product.sku, product.barcode]
                                  .filter(Boolean)
                                  .some((value) => value?.toLocaleLowerCase('pt-BR').includes(term))
                              );
                            })
                            .map((product) => (
                              <option key={product.id} value={product.id}>
                                {product.name}
                                {product.sku ? ` — ${product.sku}` : ''}
                              </option>
                            ))}
                        </Select>
                      </Field>
                      <Field id={`sale-quantity-${item.key}`} label="Quantidade" required>
                        <Input
                          id={`sale-quantity-${item.key}`}
                          type="number"
                          min="0.001"
                          step="0.001"
                          inputMode="decimal"
                          value={item.quantity}
                          required
                          onChange={(event) =>
                            updateItem(item.key, {
                              quantity: event.target.value,
                            })
                          }
                        />
                      </Field>
                      <Field
                        id={`sale-unit-price-${item.key}`}
                        label="Preço unitário"
                        hint="Vazio = preço da API"
                      >
                        <Input
                          id={`sale-unit-price-${item.key}`}
                          type="number"
                          min="0"
                          step="0.01"
                          inputMode="decimal"
                          value={item.unitPrice}
                          onChange={(event) =>
                            updateItem(item.key, {
                              unitPrice: event.target.value,
                            })
                          }
                        />
                      </Field>
                      <Button
                        type="button"
                        variant="ghost"
                        className="px-3 text-danger"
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
                      {item.productId && warehouseId ? (
                        <p className="text-xs text-muted sm:col-span-3">
                          Disponível neste depósito:{' '}
                          {formatNumber(
                            data.stock.find(
                              (stock) =>
                                stock.productId === item.productId &&
                                stock.warehouseId === warehouseId,
                            )?.availableQuantity ?? 0,
                          )}
                          . O rascunho reserva essa quantidade.
                        </p>
                      ) : null}
                    </div>
                  ))}
                </div>
              </Card>
            </div>

            <Card className="h-fit p-5 sm:p-6">
              <h2 className="text-lg font-semibold">Finalizar cadastro</h2>
              <p className="mt-2 text-sm leading-relaxed text-muted">
                A venda será criada sem confirmação automática. Revise-a na listagem antes de
                confirmar.
              </p>
              <div className="mt-5 rounded-lg bg-surface-subtle p-4">
                <p className="text-xs font-medium uppercase tracking-wide text-muted">
                  Total estimado
                </p>
                <p className="mt-1 text-2xl font-semibold">{formatCurrency(estimatedTotal)}</p>
                <p className="mt-2 text-xs leading-relaxed text-muted">
                  Estimativa da tela. Crédito, desconto e estoque são decididos pela API.
                </p>
              </div>
              {submitError ? (
                <div className="mt-5">
                  <InlineAlert>{submitError}</InlineAlert>
                </div>
              ) : null}
              {!data.customers.length || !data.products.length ? (
                <div className="mt-5">
                  <InlineAlert>
                    Cadastre ao menos um cliente e um produto antes de criar a venda.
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
                  !data.customers.length ||
                  !data.products.length ||
                  !warehouses.length
                }
              >
                {submitting ? 'Criando venda...' : 'Criar venda'}
              </Button>
            </Card>
          </div>
        </form>
      ) : null}
    </div>
  );
}
