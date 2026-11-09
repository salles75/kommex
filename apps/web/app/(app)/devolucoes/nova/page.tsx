'use client';

import { IconArrowLeft, IconPlus } from '@tabler/icons-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useMemo, useState } from 'react';

import { LineEditor } from '@/components/forms/line-editor';
import { Button } from '@/components/ui/button';
import { ErrorState, InlineAlert, LoadingState } from '@/components/ui/feedback';
import { Field, Input, Select, Textarea } from '@/components/ui/fields';
import { Card, PageHeader } from '@/components/ui/page';
import { apiFetch, normalizeOrders, normalizePurchaseOrders } from '@/lib/api';
import { createIdempotencyKey } from '@/lib/idempotency';
import { formatCurrency } from '@/lib/format';
import type { OrderView, PurchaseOrderView } from '@/lib/types';
import { useResource } from '@/lib/use-resource';
import { describeFailure } from '@/lib/failure';

interface DraftItem {
  key: number;
  productId: string;
  quantity: string;
}

export default function NewReturnPage(): React.ReactNode {
  const router = useRouter();
  const [kind, setKind] = useState<'SALE' | 'PURCHASE'>('SALE');
  const [sourceId, setSourceId] = useState('');
  const [notes, setNotes] = useState('');
  const [items, setItems] = useState<DraftItem[]>([{ key: 1, productId: '', quantity: '1' }]);
  const [nextKey, setNextKey] = useState(2);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const loader = useCallback(async () => {
    const [sales, purchases] = await Promise.all([
      normalizeOrders(await apiFetch('sales/orders')),
      normalizePurchaseOrders(await apiFetch('purchases/orders')),
    ]);
    return {
      sales: sales.filter((order) => order.status.toUpperCase() === 'CONFIRMED'),
      purchases: purchases.filter((order) => order.status === 'RECEIVED'),
    };
  }, []);
  const { data, error, loading, reload } = useResource(loader, { key: 'screen:return-new', tags: ['sales', 'purchases'] });
  const sources = useMemo(
    (): Array<OrderView | PurchaseOrderView> =>
      kind === 'SALE' ? (data?.sales ?? []) : (data?.purchases ?? []),
    [data, kind],
  );
  const selected = useMemo(() => sources.find((item) => item.id === sourceId), [sources, sourceId]);
  const sourceItems =
    selected && 'items' in selected
      ? selected.items.map((item) => ({
          productId: item.productId,
          productName: item.productName,
          quantity: item.quantity,
        }))
      : [];

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setSubmitError(null);
    try {
      if (kind === 'SALE') {
        const created = (await apiFetch('sales/returns', {
          method: 'POST',
          body: JSON.stringify({
            salesOrderId: sourceId,
            notes: notes.trim() || null,
            idempotencyKey: createIdempotencyKey(),
            items: items.map((item) => ({
              productId: item.productId,
              quantity: Number(item.quantity),
            })),
          }),
        })) as { id: string };
        router.push(`/devolucoes/vendas/${created.id}`);
      } else {
        const created = (await apiFetch('purchases/returns', {
          method: 'POST',
          body: JSON.stringify({
            purchaseOrderId: sourceId,
            notes: notes.trim() || null,
            idempotencyKey: createIdempotencyKey(),
            items: items.map((item) => ({
              productId: item.productId,
              quantity: Number(item.quantity),
            })),
          }),
        })) as { id: string };
        router.push(`/devolucoes/compras/${created.id}`);
      }
      router.refresh();
    } catch (caught) {
      setSubmitError(
        describeFailure(caught, 'Não foi possível criar a devolução.',)
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Nova devolução"
        description="O rascunho não mexe no estoque. Confirmar a de venda devolve a quantidade. Confirmar a de compra tira a quantidade."
        actions={
          <Button variant="secondary" asChild>
            <Link href="/devolucoes">
              <IconArrowLeft className="size-4" />
              Voltar
            </Link>
          </Button>
        }
      />
      {loading ? <LoadingState label="Carregando documentos de origem..." /> : null}
      {error ? <ErrorState message={error} onRetry={reload} /> : null}
      {data ? (
        <form onSubmit={submit} className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="space-y-6">
            <Card className="p-5 sm:p-6">
              <h2 className="text-lg font-semibold">De onde veio</h2>
              <p className="mt-1 text-sm text-muted">
                Só entra venda já confirmada ou compra já recebida. A quantidade não pode passar do que saiu naquele documento.
              </p>
              <div className="mt-5 grid gap-5 sm:grid-cols-2">
                <Field id="return-kind" label="O que está voltando" required>
                  <Select
                    id="return-kind"
                    value={kind}
                    onChange={(event) => {
                      setKind(event.target.value as 'SALE' | 'PURCHASE');
                      setSourceId('');
                    }}
                  >
                    <option value="SALE">Cliente devolvendo uma venda</option>
                    <option value="PURCHASE">Loja devolvendo uma compra</option>
                  </Select>
                </Field>
                <Field
                  id="return-source"
                  label={kind === 'SALE' ? 'Venda confirmada' : 'Compra recebida'}
                  required
                >
                  <Select
                    id="return-source"
                    value={sourceId}
                    onChange={(event) => setSourceId(event.target.value)}
                    required
                  >
                    <option value="">Selecione</option>
                    {sources.map((source) => (
                      <option key={source.id} value={source.id}>
                        {source.number}
                        {'customerName' in source && source.customerName
                          ? ` — ${source.customerName}`
                          : ''}
                        {'supplierName' in source && source.supplierName
                          ? ` — ${source.supplierName}`
                          : ''}
                      </option>
                    ))}
                  </Select>
                </Field>
                <div className="sm:col-span-2">
                  <Field id="return-notes" label="Anotação" hint="Só a equipe vê.">
                    <Textarea
                      id="return-notes"
                      value={notes}
                      onChange={(event) => setNotes(event.target.value)}
                    />
                  </Field>
                </div>
              </div>
            </Card>
            <Card>
              <div className="flex items-center justify-between gap-3 border-b p-5 sm:px-6">
                <div>
                  <h2 className="text-lg font-semibold">O que volta</h2>
                  <p className="mt-1 text-sm text-muted">
                    A quantidade não pode passar do que saiu no documento.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    setItems((current) => [
                      ...current,
                      { key: nextKey, productId: '', quantity: '1' },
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
                  >
                    <Field id={`return-product-${item.key}`} label={`Produto ${index + 1}`} required>
                      <Select
                        id={`return-product-${item.key}`}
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
                        {sourceItems.map((sourceItem) => (
                          <option key={sourceItem.productId} value={sourceItem.productId}>
                            {sourceItem.productName} · original {sourceItem.quantity}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field id={`return-qty-${item.key}`} label="Quantidade" required>
                      <Input
                        id={`return-qty-${item.key}`}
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
          <Card className="h-fit p-5 sm:p-6">
            <h2 className="text-lg font-semibold">Criar rascunho</h2>
            <p className="mt-2 text-sm text-muted">
              {kind === 'SALE'
                ? 'Ao confirmar, a quantidade volta para o depósito da venda.'
                : 'Ao confirmar, a quantidade sai do depósito da compra.'}
            </p>
            {selected && 'total' in selected ? (
              <p className="mt-4 text-sm">
                Documento original: {formatCurrency(selected.total ?? null)}
              </p>
            ) : null}
            {submitError ? (
              <div className="mt-5">
                <InlineAlert>{submitError}</InlineAlert>
              </div>
            ) : null}
            {!sources.length ? (
              <div className="mt-5">
                <InlineAlert>
                  {kind === 'SALE' ? (
                    <>
                      Nenhuma venda confirmada.{' '}
                      <Link href="/vendas/nova" className="font-semibold underline">
                        Novo pedido
                      </Link>
                    </>
                  ) : (
                    <>
                      Nenhuma compra recebida.{' '}
                      <Link href="/compras/nova" className="font-semibold underline">
                        Nova compra
                      </Link>
                    </>
                  )}
                </InlineAlert>
              </div>
            ) : null}
            <Button className="mt-6 w-full" type="submit" disabled={submitting || !sources.length}>
              {submitting ? 'Criando...' : 'Criar devolução'}
            </Button>
          </Card>
        </form>
      ) : null}
    </div>
  );
}
