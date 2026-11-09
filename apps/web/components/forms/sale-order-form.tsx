'use client';

import { IconArrowLeft, IconPlus } from '@tabler/icons-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { LineEditor } from '@/components/forms/line-editor';
import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/fields';
import { ErrorState, InlineAlert, LoadingState } from '@/components/ui/feedback';
import { Card, PageHeader } from '@/components/ui/page';
import {
  apiFetch,
  normalizeCustomers,
  normalizePriceLists,
  normalizeProducts,
  normalizeStock,
  normalizeWarehouses,
} from '@/lib/api';
import { createIdempotencyKey } from '@/lib/idempotency';
import type { CreateSalesOrderRequest } from '@/lib/contract-types';
import { formatCurrency, formatNumber } from '@/lib/format';
import { parseLocalizedDecimal, unmask } from '@/lib/form-utils';
import { searchProducts } from '@/lib/product-search';
import type {
  CustomerView,
  OrderView,
  PriceListView,
  ProductView,
  StockView,
  WarehouseView,
} from '@/lib/types';
import { useResource } from '@/lib/use-resource';
import { describeFailure } from '@/lib/failure';

interface SaleDependencies {
  customers: CustomerView[];
  products: ProductView[];
  stock: StockView[];
  warehouses: WarehouseView[];
  priceLists: PriceListView[];
  packages: ProductPackageView[];
}

interface ProductPackageView {
  id: string;
  productId: string;
  name: string;
  factor: string | number;
}

interface ResolvedPriceView {
  unitPrice: number;
  listUnitPrice: number;
  discountPercent: number;
  maxDiscountPercent: number;
  priceListName: string | null;
  limited: boolean;
}

interface DraftItem {
  key: number;
  productId: string;
  quantity: string;
  unitPrice: string;
  packageId: string;
  discountPercent: string;
  search: string;
}

export default function NewSalePage(): React.ReactNode {
  return <SaleOrderForm />;
}

export function SaleOrderForm({ order }: { order?: OrderView }): React.ReactNode {
  const router = useRouter();
  const [items, setItems] = useState<DraftItem[]>(
    order?.items.length
      ? order.items.map((item, index) => ({
          key: index + 1,
          productId: item.productId,
          quantity: String(item.quantity),
          unitPrice: item.unitPrice == null ? '' : String(item.unitPrice),
          packageId: '',
          discountPercent: '',
          search: '',
        }))
      : [
          {
            key: 1,
            productId: '',
            quantity: '1',
            unitPrice: '',
            packageId: '',
            discountPercent: '',
            search: '',
          },
        ],
  );
  const [customerSearch, setCustomerSearch] = useState('');
  const [warehouseId, setWarehouseId] = useState(order?.warehouseId ?? '');
  const [customerId, setCustomerId] = useState(order?.customerId ?? '');
  const [priceListId, setPriceListId] = useState(order?.priceListId ?? '');
  const [orderDiscount, setOrderDiscount] = useState('');
  const [freightAmount, setFreightAmount] = useState('');
  const [carrierName, setCarrierName] = useState(order?.carrierName ?? '');
  const [installmentCount, setInstallmentCount] = useState('1');
  const [resolvedPrices, setResolvedPrices] = useState<Record<number, ResolvedPriceView>>({});
  const [priceErrors, setPriceErrors] = useState<Record<number, string>>({});
  const [nextKey, setNextKey] = useState((order?.items.length ?? 1) + 1);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const loader = useCallback(async (): Promise<SaleDependencies> => {
    const [
      customersPayload,
      productsPayload,
      stockPayload,
      warehousesPayload,
      listsPayload,
      packagesPayload,
    ] = await Promise.all([
      apiFetch('customers'),
      apiFetch('products'),
      apiFetch('inventory/stock'),
      apiFetch('inventory/warehouses'),
      apiFetch('pricing/lists'),
      apiFetch<ProductPackageView[]>('product-packages'),
    ]);
    const lists = normalizePriceLists(listsPayload).filter((list) => list.status === 'ACTIVE');
    return {
      customers: normalizeCustomers(customersPayload),
      products: normalizeProducts(productsPayload),
      stock: normalizeStock(stockPayload),
      warehouses: normalizeWarehouses(warehousesPayload).filter((warehouse) => warehouse.active),
      priceLists: lists,
      packages: packagesPayload,
    };
  }, []);
  const { data, error, loading, reload } = useResource(loader, {
    key: 'screen:sale-form',
    tags: ['customers', 'products', 'inventory', 'pricing', 'product-packages'],
  });
  const warehouses = data?.warehouses ?? [];
  useEffect(() => {
    if (!data) return;
    let canceled = false;
    const timer = window.setTimeout(async () => {
      const nextPrices: Record<number, ResolvedPriceView> = {};
      const nextErrors: Record<number, string> = {};
      await Promise.all(
        items.map(async (item) => {
          const quantity = parseLocalizedDecimal(item.quantity);
          if (!item.productId || quantity == null || quantity <= 0) return;
          const params = new URLSearchParams({
            productId: item.productId,
            quantity: String(quantity),
          });
          if (customerId) params.set('customerId', customerId);
          if (priceListId) params.set('priceListId', priceListId);
          if (item.packageId) params.set('packageId', item.packageId);
          const itemDiscount = parseLocalizedDecimal(item.discountPercent);
          const totalDiscount = parseLocalizedDecimal(orderDiscount);
          if (itemDiscount != null) params.set('itemDiscountPercent', String(itemDiscount));
          if (totalDiscount != null) params.set('orderDiscountPercent', String(totalDiscount));
          try {
            nextPrices[item.key] = await apiFetch<ResolvedPriceView>(
              `pricing/resolve?${params.toString()}`,
            );
          } catch (caught) {
            nextErrors[item.key] =
              describeFailure(caught, 'Não foi possível calcular o preço.');
          }
        }),
      );
      if (!canceled) {
        setResolvedPrices(nextPrices);
        setPriceErrors(nextErrors);
      }
    }, 180);
    return () => {
      canceled = true;
      window.clearTimeout(timer);
    };
  }, [customerId, data, items, orderDiscount, priceListId]);
  const visibleCustomers = useMemo(() => {
    const term = customerSearch.trim().toLocaleLowerCase('pt-BR');
    const documentTerm = unmask(term) ?? '';
    return (data?.customers ?? []).filter((customer) => {
      const active = (customer.status ?? 'ACTIVE').toUpperCase() === 'ACTIVE';
      if (!active) return false;
      return (
        !term ||
        [customer.name, customer.code]
          .filter(Boolean)
          .some((value) => (value ?? '').toLocaleLowerCase('pt-BR').includes(term)) ||
        Boolean(
          documentTerm && (unmask(String(customer.document ?? '')) ?? '').includes(documentTerm),
        )
      );
    });
  }, [customerSearch, data]);
  const estimatedTotal = useMemo(() => {
    const merchandise = items.reduce((sum, item) => {
      const resolved = resolvedPrices[item.key];
      const typedPrice = parseLocalizedDecimal(item.unitPrice);
      const quantity = parseLocalizedDecimal(item.quantity);
      const hasDiscount = Boolean(item.discountPercent.trim() || orderDiscount.trim());
      const price = hasDiscount ? resolved?.unitPrice : (typedPrice ?? resolved?.unitPrice);
      return sum + (price ?? 0) * (quantity ?? 0);
    }, 0);
    return merchandise + (parseLocalizedDecimal(freightAmount) ?? 0);
  }, [freightAmount, items, orderDiscount, resolvedPrices]);

  function updateItem(key: number, patch: Partial<DraftItem>) {
    setItems((current) => current.map((item) => (item.key === key ? { ...item, ...patch } : item)));
  }

  function addItem() {
    setItems((current) => [
      ...current,
      {
        key: nextKey,
        productId: '',
        quantity: '1',
        unitPrice: '',
        packageId: '',
        discountPercent: '',
        search: '',
      },
    ]);
    setNextKey((value) => value + 1);
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setSubmitError(null);
    const form = new FormData(event.currentTarget);
    const parsedItems = items.map((item) => ({
      item,
      quantity: parseLocalizedDecimal(item.quantity),
      unitPrice: parseLocalizedDecimal(item.unitPrice),
      discountPercent: parseLocalizedDecimal(item.discountPercent),
    }));
    const freight = parseLocalizedDecimal(freightAmount);
    const discount = parseLocalizedDecimal(orderDiscount);
    const installments = Number(installmentCount);
    if (
      parsedItems.some(
        ({ item, quantity, unitPrice, discountPercent }) =>
          !item.productId ||
          quantity == null ||
          quantity <= 0 ||
          (item.unitPrice.trim() !== '' && unitPrice == null) ||
          (item.discountPercent.trim() !== '' && discountPercent == null),
      ) ||
      (freightAmount.trim() !== '' && freight == null) ||
      (orderDiscount.trim() !== '' && discount == null) ||
      !Number.isInteger(installments) ||
      installments < 1
    ) {
      setSubmitError('Revise quantidades, preços, descontos, frete e parcelas antes de continuar.');
      setSubmitting(false);
      return;
    }
    const input: CreateSalesOrderRequest = {
      customerId: customerId || undefined,
      warehouseId: String(form.get('warehouseId') ?? ''),
      priceListId: priceListId || undefined,
      ...(freight != null ? { freightAmount: freight } : {}),
      ...(carrierName.trim() ? { carrierName: carrierName.trim() } : {}),
      ...(discount != null ? { discountPercent: discount } : {}),
      installmentCount: installments,
      idempotencyKey: createIdempotencyKey(),
      items: parsedItems.map(({ item, quantity, unitPrice, discountPercent }) => {
        return {
          productId: item.productId,
          quantity: quantity!,
          ...(unitPrice != null ? { unitPrice } : {}),
          ...(discountPercent != null ? { discountPercent } : {}),
          ...(item.packageId ? { packageId: item.packageId } : {}),
        };
      }),
    };

    try {
      if (order) {
        const { idempotencyKey: _idempotencyKey, ...updateInput } = input;
        void _idempotencyKey;
        await apiFetch(`sales/orders/${encodeURIComponent(order.id)}`, {
          method: 'PATCH',
          body: JSON.stringify(updateInput),
        });
      } else {
        await apiFetch('sales/orders', {
          method: 'POST',
          body: JSON.stringify(input),
        });
      }
      router.push(order ? `/vendas/${order.id}` : '/vendas');
      router.refresh();
    } catch (caught) {
      setSubmitError(describeFailure(caught, 'Não foi possível criar a venda.'));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={order ? `Editar pedido ${order.number}` : 'Novo pedido'}
        description={
          order
            ? 'Ao salvar, a reserva anterior é trocada pela nova de uma vez. Pedido do backoffice emite NF-e: o cliente precisa de documento e endereço; contribuinte precisa de inscrição estadual; despacho precisa da transportadora.'
            : 'Pedido do backoffice. Reserva o estoque na hora e, depois de confirmado, emite NF-e. Cliente com documento e endereço; contribuinte com inscrição estadual; despacho com transportadora.'
        }
        actions={
          <Button variant="secondary" asChild>
            <Link href={order ? `/vendas/${order.id}` : '/vendas'}>
              <IconArrowLeft className="size-4" />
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
                <h2 className="text-lg font-semibold">Quem compra</h2>
                <p className="mt-1 text-sm text-muted">
                  Cliente inativo ou bloqueado não entra aqui. A lista de preço do cliente vem
                  junto, se existir.
                </p>
                <div className="mt-5 grid gap-5 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <Field
                      id="sale-customer-search"
                      label="Buscar cliente"
                      hint="Nome, documento ou código."
                    >
                      <Input
                        id="sale-customer-search"
                        type="search"
                        placeholder="Digite para filtrar a lista"
                        value={customerSearch}
                        onChange={(event) => setCustomerSearch(event.target.value)}
                      />
                    </Field>
                  </div>
                  <Field id="sale-customer" label="Cliente" required>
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
                  <Field
                    id="sale-price-list"
                    label="Lista de preço"
                    hint="Vazio usa o preço gravado no produto."
                  >
                    <Select
                      id="sale-price-list"
                      value={priceListId}
                      onChange={(event) => setPriceListId(event.target.value)}
                    >
                      <option value="">Preço do cadastro</option>
                      {data.priceLists.map((list) => (
                        <option key={list.id} value={list.id}>
                          {list.name}
                          {list.isDefault ? ' (padrão)' : ''}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field
                    id="sale-warehouse"
                    label="Depósito"
                    required
                    hint="A quantidade deste pedido sai daqui."
                  >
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
                  <Field id="sale-order-discount" label="Desconto geral (%)">
                    <Input
                      id="sale-order-discount"
                      inputMode="decimal"
                      placeholder="0"
                      value={orderDiscount}
                      onChange={(event) => setOrderDiscount(event.target.value)}
                    />
                  </Field>
                  <Field
                    id="sale-carrier"
                    label="Transportadora"
                    info="Correio ou transportadora torna a venda uma NF-e. Entrega local, sem despacho, não preenche este campo."
                  >
                    <Input
                      id="sale-carrier"
                      maxLength={160}
                      value={carrierName}
                      onChange={(event) => setCarrierName(event.target.value)}
                    />
                  </Field>
                  <Field id="sale-freight" label="Frete">
                    <Input
                      id="sale-freight"
                      inputMode="decimal"
                      placeholder="0,00"
                      value={freightAmount}
                      onChange={(event) => setFreightAmount(event.target.value)}
                    />
                  </Field>
                  <Field
                    id="sale-installments"
                    label="Parcelas"
                    hint="O restante financiado será dividido neste número."
                  >
                    <Input
                      id="sale-installments"
                      type="number"
                      min="1"
                      max="48"
                      step="1"
                      value={installmentCount}
                      onChange={(event) => setInstallmentCount(event.target.value)}
                    />
                  </Field>
                </div>
              </Card>

              <Card>
                <div className="flex items-center justify-between gap-3 border-b p-5 sm:px-6">
                  <div>
                    <h2 className="text-lg font-semibold">O que vai no pedido</h2>
                    <p className="mt-1 text-sm text-muted">
                      Deixe o preço em branco para usar o cadastro do produto. O saldo mostrado é
                      deste depósito.
                    </p>
                  </div>
                  <Button type="button" variant="secondary" onClick={addItem}>
                    <IconPlus className="size-4" />
                    <span className="hidden sm:inline">Adicionar item</span>
                  </Button>
                </div>
                <div>
                  {items.map((item, index) => (
                    <LineEditor
                      key={item.key}
                      columns="sm:grid-cols-2 xl:grid-cols-[minmax(12rem,1fr)_9rem_7rem_9rem_7rem_2.75rem]"
                      removeLabel={`Remover produto ${index + 1}`}
                      removeDisabled={items.length === 1}
                      onRemove={() =>
                        setItems((current) =>
                          current.filter((candidate) => candidate.key !== item.key),
                        )
                      }
                      filter={
                        <Field
                          id={`sale-product-search-${item.key}`}
                          label={`Buscar produto ${index + 1}`}
                        >
                          <Input
                            id={`sale-product-search-${item.key}`}
                            type="search"
                            placeholder="Nome, código ou código de barras"
                            value={item.search}
                            onChange={(event) =>
                              updateItem(item.key, { search: event.target.value })
                            }
                          />
                        </Field>
                      }
                      note={
                        item.productId ? (
                          <>
                            {warehouseId
                              ? `Disponível: ${formatNumber(
                                  data.stock.find(
                                    (stock) =>
                                      stock.productId === item.productId &&
                                      stock.warehouseId === warehouseId,
                                  )?.availableQuantity ?? 0,
                                )}. `
                              : ''}
                            {resolvedPrices[item.key]
                              ? `Preço: ${formatCurrency(resolvedPrices[item.key].unitPrice)}${
                                  resolvedPrices[item.key].priceListName
                                    ? ` (${resolvedPrices[item.key].priceListName})`
                                    : ''
                                }.`
                              : ''}
                            {resolvedPrices[item.key]?.limited
                              ? ' O desconto foi limitado pela política comercial.'
                              : ''}
                            {priceErrors[item.key] ? ` ${priceErrors[item.key]}` : ''}
                          </>
                        ) : null
                      }
                    >
                      <Field id={`sale-product-${item.key}`} label="Produto" required>
                        <Select
                          id={`sale-product-${item.key}`}
                          value={item.productId}
                          required
                          onChange={(event) =>
                            updateItem(item.key, {
                              productId: event.target.value,
                              packageId: '',
                            })
                          }
                        >
                          <option value="">Selecione um produto</option>
                          {searchProducts(data.products, item.search).map((product) => (
                            <option key={product.id} value={product.id}>
                              {product.name}
                              {product.sku ? ` — ${product.sku}` : ''}
                            </option>
                          ))}
                        </Select>
                      </Field>
                      <Field id={`sale-package-${item.key}`} label="Embalagem">
                        <Select
                          id={`sale-package-${item.key}`}
                          value={item.packageId}
                          onChange={(event) =>
                            updateItem(item.key, { packageId: event.target.value })
                          }
                          disabled={!item.productId}
                        >
                          <option value="">Unidade base</option>
                          {data.packages
                            .filter((productPackage) => productPackage.productId === item.productId)
                            .map((productPackage) => (
                              <option key={productPackage.id} value={productPackage.id}>
                                {productPackage.name} × {productPackage.factor}
                              </option>
                            ))}
                        </Select>
                      </Field>
                      <Field id={`sale-quantity-${item.key}`} label="Quantidade" required>
                        <Input
                          id={`sale-quantity-${item.key}`}
                          className="tabular-nums"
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
                      <Field id={`sale-unit-price-${item.key}`} label="Preço unitário">
                        <Input
                          id={`sale-unit-price-${item.key}`}
                          className="tabular-nums"
                          inputMode="decimal"
                          placeholder="Do cadastro"
                          value={item.unitPrice}
                          onChange={(event) =>
                            updateItem(item.key, {
                              unitPrice: event.target.value,
                            })
                          }
                        />
                      </Field>
                      <Field id={`sale-discount-${item.key}`} label="Desconto (%)">
                        <Input
                          id={`sale-discount-${item.key}`}
                          className="tabular-nums"
                          inputMode="decimal"
                          placeholder="0"
                          value={item.discountPercent}
                          onChange={(event) =>
                            updateItem(item.key, { discountPercent: event.target.value })
                          }
                        />
                      </Field>
                    </LineEditor>
                  ))}
                </div>
              </Card>
            </div>

            <Card className="h-fit p-5 sm:p-6">
              <h2 className="text-lg font-semibold">
                {order ? 'Salvar pedido' : 'Criar rascunho'}
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-muted">
                O pedido fica na coluna Pedido, com o estoque já reservado. A confirmação registra o
                pagamento.
              </p>
              <div className="mt-5 rounded-lg bg-surface-subtle p-4">
                <p className="text-xs font-medium uppercase tracking-wide text-muted">
                  Total estimado
                </p>
                <p className="mt-1 text-2xl font-semibold">{formatCurrency(estimatedTotal)}</p>
                <p className="mt-2 text-xs leading-relaxed text-muted">
                  Estimativa da tela. Crédito, desconto e estoque são conferidos ao salvar.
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
                    Falta cliente ou produto para montar o pedido.{' '}
                    <Link href="/clientes/novo" className="font-semibold underline">
                      Novo cliente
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
                    antes de criar o pedido.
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
                {submitting ? 'Salvando...' : order ? 'Salvar alterações' : 'Criar pedido'}
              </Button>
            </Card>
          </div>
        </form>
      ) : null}
    </div>
  );
}
