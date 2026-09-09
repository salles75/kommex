'use client';

import { ArrowLeft, Plus, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useState } from 'react';

import { Button } from '@/components/ui/button';
import { ErrorState, InlineAlert, LoadingState } from '@/components/ui/feedback';
import { Field, Input, Select, Textarea } from '@/components/ui/fields';
import { Card, PageHeader } from '@/components/ui/page';
import { apiFetch, normalizeProducts, normalizeStock, normalizeWarehouses } from '@/lib/api';
import type { CreateInventoryTransferRequest } from '@/lib/contract-types';
import { formatNumber } from '@/lib/format';
import { useResource } from '@/lib/use-resource';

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
  const { data, error, loading, reload } = useResource(loader);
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
      idempotencyKey: crypto.randomUUID(),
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
        caught instanceof Error ? caught.message : 'Não foi possível criar a transferência.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Nova transferência"
        description="O rascunho não move estoque. A conclusão é atômica e valida o saldo disponível."
        actions={
          <Button variant="secondary" asChild>
            <Link href="/estoque/transferencias">
              <ArrowLeft className="size-4" />
              Voltar
            </Link>
          </Button>
        }
      />
      {loading ? <LoadingState label="Carregando depósitos..." /> : null}
      {error ? <ErrorState message={error} onRetry={reload} /> : null}
      {data ? (
        <form onSubmit={submit} className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="space-y-6">
            <Card className="p-5 sm:p-6">
              <h2 className="text-lg font-semibold">Depósitos</h2>
              <div className="mt-5 grid gap-5 sm:grid-cols-2">
                <Field id="from-warehouse" label="Origem" required>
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
                <Field id="to-warehouse" label="Destino" required>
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
                  <Field id="transfer-notes" label="Observações">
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
                <h2 className="text-lg font-semibold">Itens</h2>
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
                  <Plus className="size-4" />
                  Adicionar
                </Button>
              </div>
              {items.map((item, index) => (
                <div
                  key={item.key}
                  className="grid gap-4 border-t p-5 sm:grid-cols-[minmax(0,1fr)_8rem_auto] sm:px-6"
                >
                  <Field
                    id={`transfer-product-${item.key}`}
                    label={`Produto ${index + 1}`}
                    required
                  >
                    <Input
                      className="mb-2"
                      type="search"
                      placeholder="Buscar"
                      value={item.search}
                      onChange={(event) =>
                        setItems((current) =>
                          current.map((row) =>
                            row.key === item.key ? { ...row, search: event.target.value } : row,
                          ),
                        )
                      }
                    />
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
                      {data.products
                        .filter((product) => {
                          const term = item.search.trim().toLocaleLowerCase('pt-BR');
                          return (
                            !term ||
                            [product.name, product.sku]
                              .filter(Boolean)
                              .some((value) => value?.toLocaleLowerCase('pt-BR').includes(term))
                          );
                        })
                        .map((product) => (
                          <option key={product.id} value={product.id}>
                            {product.name}
                          </option>
                        ))}
                    </Select>
                  </Field>
                  <Field id={`transfer-qty-${item.key}`} label="Quantidade" required>
                    <Input
                      id={`transfer-qty-${item.key}`}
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
                  <Button
                    type="button"
                    variant="ghost"
                    className="text-danger"
                    disabled={items.length === 1}
                    onClick={() =>
                      setItems((current) => current.filter((row) => row.key !== item.key))
                    }
                  >
                    <Trash2 className="size-4" />
                  </Button>
                  {item.productId && fromWarehouseId ? (
                    <p className="text-xs text-muted sm:col-span-3">
                      Disponível na origem: {formatNumber(available(item.productId))}
                    </p>
                  ) : null}
                </div>
              ))}
            </Card>
          </div>
          <Card className="h-fit p-5 sm:p-6">
            <h2 className="text-lg font-semibold">Criar rascunho</h2>
            <p className="mt-2 text-sm text-muted">
              A transferência só baixa o estoque da origem quando for concluída na tela de detalhes.
            </p>
            {submitError ? (
              <div className="mt-5">
                <InlineAlert>{submitError}</InlineAlert>
              </div>
            ) : null}
            {warehouses.length < 2 ? (
              <div className="mt-5">
                <InlineAlert>É necessário ter ao menos dois depósitos ativos.</InlineAlert>
              </div>
            ) : null}
            <Button
              className="mt-6 w-full"
              type="submit"
              disabled={submitting || warehouses.length < 2}
            >
              {submitting ? 'Criando...' : 'Criar transferência'}
            </Button>
          </Card>
        </form>
      ) : null}
    </div>
  );
}
