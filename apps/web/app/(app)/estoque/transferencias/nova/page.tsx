'use client';

import { IconArrowLeft, IconPlus } from '@tabler/icons-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useState } from 'react';

import { LineEditor } from '@/components/forms/line-editor';
import { InventoryNav } from '@/components/layout/inventory-nav';
import { Button } from '@/components/ui/button';
import { ErrorState, InlineAlert, LoadingState } from '@/components/ui/feedback';
import { Field, Input, Select, Textarea } from '@/components/ui/fields';
import { Card, PageHeader } from '@/components/ui/page';
import { apiFetch, normalizeProducts, normalizeStock, normalizeWarehouses } from '@/lib/api';
import { createIdempotencyKey } from '@/lib/idempotency';
import type { CreateInventoryTransferRequest } from '@/lib/contract-types';
import { formatNumber } from '@/lib/format';
import { searchProducts } from '@/lib/product-search';
import { useResource } from '@/lib/use-resource';
import { describeFailure } from '@/lib/failure';

interface DraftItem {
  key: number;
  productId: string;
  quantity: string;
  search: string;
}

export default function NewTransferPage(): React.ReactNode {
  const router = useRouter();
  const [fromWarehouseId, setFromWarehouseId] = useState('');
  const [toWarehouseId, setToWarehouseId] = useState('');
  const [notes, setNotes] = useState('');
  const [items, setItems] = useState<DraftItem[]>([
    { key: 1, productId: '', quantity: '1', search: '' },
  ]);
  const [nextKey, setNextKey] = useState(2);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const loader = useCallback(async () => {
    const [warehouses, products, stock] = await Promise.all([
      normalizeWarehouses(await apiFetch('inventory/warehouses')),
      normalizeProducts(await apiFetch('products')),
      normalizeStock(await apiFetch('inventory/stock')),
    ]);
    return {
      warehouses: warehouses.filter((warehouse) => warehouse.active),
      products: products.filter(
        (product) => product.status === 'ACTIVE' && product.kind === 'PRODUCT',
      ),
      stock,
    };
  }, []);
  const { data, error, loading, reload } = useResource(loader, { key: 'screen:transfer-new', tags: ['inventory', 'products'] });
  const warehouses = data?.warehouses ?? [];

  function available(productId: string): number {
    if (!fromWarehouseId) return 0;
    return (
      data?.stock.find((row) => row.productId === productId && row.warehouseId === fromWarehouseId)
        ?.availableQuantity ?? 0
    );
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setSubmitError(null);
    const input: CreateInventoryTransferRequest = {
      fromWarehouseId,
      toWarehouseId,
      notes: notes.trim() || null,
      idempotencyKey: createIdempotencyKey(),
      items: items.map((item) => ({ productId: item.productId, quantity: Number(item.quantity) })),
    };
    try {
      const created = (await apiFetch('inventory/transfers', {
        method: 'POST',
        body: JSON.stringify(input),
      })) as { id: string };
      router.push(`/estoque/transferencias/${created.id}`);
      router.refresh();
    } catch (caught) {
      setSubmitError(
        describeFailure(caught, 'Não foi possível criar a transferência.',)
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Nova transferência"
        description="O rascunho não mexe no estoque. Concluir tira da origem e coloca no destino de uma vez."
        actions={
          <Button variant="secondary" asChild>
            <Link href="/estoque/transferencias">
              <IconArrowLeft className="size-4" />
              Voltar
            </Link>
          </Button>
        }
      />
      <InventoryNav />
      {loading ? <LoadingState label="Carregando depósitos..." /> : null}
      {error ? <ErrorState message={error} onRetry={reload} /> : null}
      {data ? (
        <form onSubmit={submit} className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="space-y-6">
            <Card className="p-5 sm:p-6">
              <h2 className="text-lg font-semibold">De onde sai e para onde vai</h2>
              <p className="mt-1 text-sm text-muted">Origem e destino precisam ser depósitos diferentes.</p>
              <div className="mt-5 grid gap-5 sm:grid-cols-2">
                <Field id="from-warehouse" label="Sai de" required>
                  <Select
                    id="from-warehouse"
                    value={fromWarehouseId}
                    onChange={(event) => setFromWarehouseId(event.target.value)}
                    required
                  >
                    <option value="">Selecione</option>
                    {warehouses.map((warehouse) => (
                      <option key={warehouse.id} value={warehouse.id}>
                        {warehouse.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field id="to-warehouse" label="Entra em" required>
                  <Select
                    id="to-warehouse"
                    value={toWarehouseId}
                    onChange={(event) => setToWarehouseId(event.target.value)}
                    required
                  >
                    <option value="">Selecione</option>
                    {warehouses
                      .filter((warehouse) => warehouse.id !== fromWarehouseId)
                      .map((warehouse) => (
                        <option key={warehouse.id} value={warehouse.id}>
                          {warehouse.name}
                        </option>
                      ))}
                  </Select>
                </Field>
                <div className="sm:col-span-2">
                  <Field id="transfer-notes" label="Anotação" hint="Só a equipe vê.">
                    <Textarea
                      id="transfer-notes"
                      value={notes}
                      onChange={(event) => setNotes(event.target.value)}
                    />
                  </Field>
                </div>
              </div>
            </Card>
            <Card>
              <div className="flex items-center justify-between gap-3 border-b p-5 sm:px-6">
                <h2 className="text-lg font-semibold">O que muda de depósito</h2>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    setItems((current) => [
                      ...current,
                      { key: nextKey, productId: '', quantity: '1', search: '' },
                    ]);
                    setNextKey((value) => value + 1);
                  }}
                >
                  <IconPlus className="size-4" />
                  Adicionar
                </Button>
              </div>
              <div>
                {items.map((item, index) => (
                  <LineEditor
                    key={item.key}
                    columns="sm:grid-cols-[minmax(0,1fr)_8rem_2.75rem]"
                    removeLabel={`Remover produto ${index + 1}`}
                    removeDisabled={items.length === 1}
                    onRemove={() =>
                      setItems((current) => current.filter((row) => row.key !== item.key))
                    }
                    filter={
                      <Field id={`transfer-product-search-${item.key}`} label={`Buscar produto ${index + 1}`}>
                        <Input
                          id={`transfer-product-search-${item.key}`}
                          type="search"
                          placeholder="Nome ou código"
                          value={item.search}
                          onChange={(event) =>
                            setItems((current) =>
                              current.map((row) =>
                                row.key === item.key ? { ...row, search: event.target.value } : row,
                              ),
                            )
                          }
                        />
                      </Field>
                    }
                    note={
                      item.productId && fromWarehouseId ? (
                        <>
                          Disponível em{' '}
                          {warehouses.find((warehouse) => warehouse.id === fromWarehouseId)?.name ??
                            'origem'}
                          : {formatNumber(available(item.productId))}. Sem este saldo, a conclusão não
                          acontece.
                        </>
                      ) : null
                    }
                  >
                    <Field id={`transfer-product-${item.key}`} label="Produto" required>
                      <Select
                        id={`transfer-product-${item.key}`}
                        value={item.productId}
                        required
                        onChange={(event) =>
                          setItems((current) =>
                            current.map((row) =>
                              row.key === item.key ? { ...row, productId: event.target.value } : row,
                            ),
                          )
                        }
                      >
                        <option value="">Selecione</option>
                        {searchProducts(data.products, item.search).map((product) => (
                          <option key={product.id} value={product.id}>
                            {product.name}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field id={`transfer-qty-${item.key}`} label="Quantidade" required>
                      <Input
                        id={`transfer-qty-${item.key}`}
                        className="tabular-nums"
                        type="number"
                        min="0.001"
                        step="0.001"
                        value={item.quantity}
                        required
                        onChange={(event) =>
                          setItems((current) =>
                            current.map((row) =>
                              row.key === item.key ? { ...row, quantity: event.target.value } : row,
                            ),
                          )
                        }
                      />
                    </Field>
                  </LineEditor>
                ))}
              </div>
            </Card>
          </div>
          <Card className="h-fit border-primary/30 bg-primary-soft p-5 sm:p-6">
            <h2 className="text-lg font-semibold">Como funciona</h2>
            <p className="mt-2 text-sm text-muted">
              Criar deixa o rascunho parado. Concluir, na tela seguinte, tira da origem e coloca no destino.
            </p>
            {submitError ? (
              <div className="mt-5">
                <InlineAlert>{submitError}</InlineAlert>
              </div>
            ) : null}
            {!data.products.length ? (
              <div className="mt-5">
                <InlineAlert>
                  Nenhum produto físico à venda.{' '}
                  <Link href="/produtos/novo" className="font-semibold underline">
                    Novo produto
                  </Link>
                </InlineAlert>
              </div>
            ) : null}
            {warehouses.length < 2 ? (
              <div className="mt-5">
                <InlineAlert>
                  Precisa de dois depósitos ativos.{' '}
                  <Link href="/estoque" className="font-semibold underline">
                    Ver estoque
                  </Link>
                </InlineAlert>
              </div>
            ) : null}
            <Button
              className="mt-6 w-full"
              type="submit"
              disabled={submitting || warehouses.length < 2 || !data.products.length}
            >
              {submitting ? 'Criando...' : 'Criar transferência'}
            </Button>
          </Card>
        </form>
      ) : null}
    </div>
  );
}
