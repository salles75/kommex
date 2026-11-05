'use client';

import { IconEye, IconPlus } from '@tabler/icons-react';
import { useCallback, useState } from 'react';

import { CodeCapture } from '@/components/catalog/code-capture';
import { LineEditor } from '@/components/forms/line-editor';
import { InventoryNav } from '@/components/layout/inventory-nav';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, InlineAlert, LoadingState } from '@/components/ui/feedback';
import { Field, Input, Select } from '@/components/ui/fields';
import { Modal } from '@/components/ui/modal';
import { Card, PageHeader } from '@/components/ui/page';
import { StatusBadge } from '@/components/ui/status-badge';
import {
  ApiError,
  apiFetch,
  canSession,
  normalizeProducts,
  normalizeSession,
  normalizeWarehouses,
} from '@/lib/api';
import { createIdempotencyKey } from '@/lib/idempotency';
import { formatDate, formatNumber } from '@/lib/format';
import { findProductByCode } from '@/lib/product-code';
import { parseLocalizedDecimal } from '@/lib/form-utils';
import type { ProductView, WarehouseView } from '@/lib/types';
import { useResource } from '@/lib/use-resource';

interface CountRow {
  id: string;
  warehouseId: string;
  warehouseName: string;
  status: string;
  itemCount: number;
  createdAt: string;
  updatedAt: string;
  postedAt: string | null;
}

interface CountDetail extends CountRow {
  items: Array<{
    id: string;
    productId: string;
    productName: string;
    productSku: string | null;
    countedQuantity: number;
    systemQuantity: number | null;
  }>;
}

interface DraftItem {
  key: number;
  productId: string;
  countedQuantity: string;
}

export default function CountsPage(): React.ReactNode {
  const loader = useCallback(async () => {
    const sessionResponse = await fetch('/api/auth/session', { cache: 'no-store' });
    const canCount = sessionResponse.ok
      ? canSession(normalizeSession(await sessionResponse.json()), 'inventory.count')
      : false;
    const [products, warehouses, counts] = await Promise.all([
      apiFetch('products'),
      apiFetch('inventory/warehouses'),
      canCount ? apiFetch<CountRow[]>('inventory/counts') : Promise.resolve([]),
    ]);
    return {
      canCount,
      products: normalizeProducts(products).filter(
        (product) => product.active && product.kind === 'PRODUCT' && product.trackStock,
      ),
      warehouses: normalizeWarehouses(warehouses).filter((warehouse) => warehouse.active),
      counts,
    };
  }, []);
  const { data, error, loading, reload } = useResource(loader, { key: 'screen:counts', tags: ['products', 'inventory'] });
  const [creatorOpen, setCreatorOpen] = useState(false);
  const [warehouseId, setWarehouseId] = useState('');
  const [items, setItems] = useState<DraftItem[]>([
    { key: 1, productId: '', countedQuantity: '0' },
  ]);
  const [nextKey, setNextKey] = useState(2);
  const [detail, setDetail] = useState<CountDetail | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function countCode(code: string) {
    const product = findProductByCode(data?.products ?? [], code);
    if (!product) {
      setFailure('Nenhum produto com esse código.');
      return;
    }
    setFailure(null);
    setItems((current) => {
      if (current.some((item) => item.productId === product.id)) return current;
      const empty = current.find((item) => !item.productId);
      if (empty) {
        return current.map((item) => (item.key === empty.key ? { ...item, productId: product.id } : item));
      }
      const key = current.reduce((max, item) => Math.max(max, item.key), 0) + 1;
      setNextKey(key + 1);
      return [...current, { key, productId: product.id, countedQuantity: '0' }];
    });
  }

  async function save(postNow: boolean) {
    setFailure(null);
    setSaving(true);
    try {
      const selectedWarehouse = warehouseId || data?.warehouses[0]?.id || '';
      const created = await apiFetch<{ id: string }>('inventory/counts', {
        method: 'POST',
        body: JSON.stringify({
          warehouseId: selectedWarehouse,
          idempotencyKey: createIdempotencyKey(),
          items: items.map((item) => {
            const countedQuantity = parseLocalizedDecimal(item.countedQuantity);
            if (countedQuantity == null || countedQuantity < 0) {
              throw new Error('Informe uma quantidade contada válida.');
            }
            return { productId: item.productId, countedQuantity };
          }),
        }),
      });
      if (postNow) {
        await apiFetch(`inventory/counts/${created.id}/post`, { method: 'POST' });
      }
      setCreatorOpen(false);
      setItems([{ key: nextKey, productId: '', countedQuantity: '0' }]);
      setNextKey((value) => value + 1);
      await reload();
    } catch (caught) {
      setFailure(
        caught instanceof ApiError ? caught.message : 'Não foi possível salvar a contagem.',
      );
    } finally {
      setSaving(false);
    }
  }

  async function openDetail(id: string) {
    setFailure(null);
    try {
      setDetail(await apiFetch<CountDetail>(`inventory/counts/${encodeURIComponent(id)}`));
    } catch (caught) {
      setFailure(caught instanceof Error ? caught.message : 'Não foi possível abrir a contagem.');
    }
  }

  async function postDraft() {
    if (!detail) return;
    setSaving(true);
    setFailure(null);
    try {
      await apiFetch(`inventory/counts/${encodeURIComponent(detail.id)}/post`, { method: 'POST' });
      setDetail(null);
      await reload();
    } catch (caught) {
      setFailure(caught instanceof Error ? caught.message : 'Não foi possível lançar a contagem.');
    } finally {
      setSaving(false);
    }
  }

  const products = (data?.products ?? []) as ProductView[];
  const warehouses = (data?.warehouses ?? []) as WarehouseView[];
  const duplicate = items.some(
    (item, index) =>
      item.productId &&
      items.findIndex((candidate) => candidate.productId === item.productId) !== index,
  );
  const invalidItems = items.some(
    (item) =>
      !item.productId ||
      parseLocalizedDecimal(item.countedQuantity) == null ||
      (parseLocalizedDecimal(item.countedQuantity) ?? -1) < 0,
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Contagens"
        description="Salve para conferir depois ou lance para ajustar o estoque pelo ledger."
        actions={
          data?.canCount ? (
            <Button onClick={() => setCreatorOpen(true)}>
              <IconPlus className="size-4" />
              Nova contagem
            </Button>
          ) : null
        }
      />
      <InventoryNav />
      {loading ? <LoadingState label="Carregando contagens..." /> : null}
      {error ? <ErrorState message={error} onRetry={reload} /> : null}
      {failure ? <InlineAlert tone="danger">{failure}</InlineAlert> : null}
      {data && !data.canCount ? (
        <InlineAlert>Seu perfil não tem permissão para criar ou lançar contagens.</InlineAlert>
      ) : null}
      {data?.canCount && !data.counts.length ? (
        <EmptyState
          title="Nenhuma contagem"
          message="Crie uma contagem com um ou mais produtos."
          action={<Button onClick={() => setCreatorOpen(true)}>Nova contagem</Button>}
        />
      ) : null}
      {data?.counts.length ? (
        <Card>
          <div className="divide-y">
            {data.counts.map((count) => (
              <article
                key={count.id}
                className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-6"
              >
                <div>
                  <p className="font-semibold">{count.warehouseName}</p>
                  <p className="text-sm text-muted">
                    {count.itemCount} {count.itemCount === 1 ? 'produto' : 'produtos'} ·{' '}
                    {formatDate(count.createdAt)}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge status={count.status} />
                  <Button
                    variant="ghost"
                    className="min-h-9 px-3"
                    onClick={() => void openDetail(count.id)}
                  >
                    <IconEye className="size-4" />
                    Abrir
                  </Button>
                </div>
              </article>
            ))}
          </div>
        </Card>
      ) : null}
      <Modal
        open={creatorOpen}
        title="Nova contagem"
        description="Informe o que existe fisicamente. Salvar não muda o estoque; lançar grava os ajustes."
        onClose={() => setCreatorOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreatorOpen(false)} disabled={saving}>
              Cancelar
            </Button>
            <Button
              variant="secondary"
              disabled={saving || duplicate || invalidItems}
              onClick={() => void save(false)}
            >
              Salvar rascunho
            </Button>
            <Button disabled={saving || duplicate || invalidItems} onClick={() => void save(true)}>
              {saving ? 'Salvando...' : 'Salvar e lançar'}
            </Button>
          </>
        }
      >
        <div className="space-y-5">
          {failure ? <InlineAlert tone="danger">{failure}</InlineAlert> : null}
          {duplicate ? (
            <InlineAlert>O mesmo produto não pode aparecer duas vezes.</InlineAlert>
          ) : null}
          <CodeCapture label="Ler código" onCode={countCode} />
          <section className="grid gap-5 sm:grid-cols-2">
          <h3 className="text-sm font-semibold sm:col-span-2">Onde contar</h3>
          <Field id="count-warehouse" label="Depósito" required>
            <Select
              id="count-warehouse"
              value={warehouseId || warehouses[0]?.id || ''}
              onChange={(event) => setWarehouseId(event.target.value)}
              required
            >
              {warehouses.map((warehouse) => (
                <option key={warehouse.id} value={warehouse.id}>
                  {warehouse.name}
                </option>
              ))}
            </Select>
          </Field>
          </section>
          <div className="overflow-hidden rounded-2xl border">
            {items.map((item, index) => (
              <LineEditor
                key={item.key}
                columns="sm:grid-cols-[minmax(0,1fr)_10rem_2.75rem]"
                removeLabel={`Remover produto ${index + 1}`}
                removeDisabled={items.length === 1}
                onRemove={() =>
                  setItems((current) => current.filter((row) => row.key !== item.key))
                }
              >
                <Field id={`count-product-${item.key}`} label={`Produto ${index + 1}`} required>
                  <Select
                    id={`count-product-${item.key}`}
                    value={item.productId}
                    onChange={(event) =>
                      setItems((current) =>
                        current.map((row) =>
                          row.key === item.key ? { ...row, productId: event.target.value } : row,
                        ),
                      )
                    }
                  >
                    <option value="">Selecione</option>
                    {products.map((product) => (
                      <option key={product.id} value={product.id}>
                        {product.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field id={`count-quantity-${item.key}`} label="Quantidade contada" required>
                  <Input
                    id={`count-quantity-${item.key}`}
                    className="tabular-nums"
                    type="number"
                    min="0"
                    step="0.001"
                    value={item.countedQuantity}
                    onChange={(event) =>
                      setItems((current) =>
                        current.map((row) =>
                          row.key === item.key
                            ? { ...row, countedQuantity: event.target.value }
                            : row,
                        ),
                      )
                    }
                  />
                </Field>
              </LineEditor>
            ))}
          </div>
          <Button
            variant="secondary"
            onClick={() => {
              setItems((current) => [
                ...current,
                { key: nextKey, productId: '', countedQuantity: '0' },
              ]);
              setNextKey((value) => value + 1);
            }}
          >
            <IconPlus className="size-4" />
            Adicionar produto
          </Button>
        </div>
      </Modal>
      <Modal
        open={detail !== null}
        title="Detalhes da contagem"
        description={
          detail ? `${detail.warehouseName} · ${formatDate(detail.createdAt)}` : undefined
        }
        onClose={() => setDetail(null)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setDetail(null)} disabled={saving}>
              Fechar
            </Button>
            {detail?.status === 'DRAFT' ? (
              <Button onClick={() => void postDraft()} disabled={saving}>
                {saving ? 'Lançando...' : 'Lançar contagem'}
              </Button>
            ) : null}
          </>
        }
      >
        {detail ? (
          <div className="space-y-4">
            <StatusBadge status={detail.status} />
            <div className="divide-y rounded-xl border">
              {detail.items.map((item) => (
                <div key={item.id} className="grid gap-2 p-4 text-sm sm:grid-cols-3">
                  <div>
                    <p className="font-semibold">{item.productName}</p>
                    <p className="text-muted">{item.productSku ?? 'Sem SKU'}</p>
                  </div>
                  <p>
                    <span className="block text-xs text-muted">Contado</span>
                    {formatNumber(item.countedQuantity)}
                  </p>
                  <p>
                    <span className="block text-xs text-muted">Antes do lançamento</span>
                    {item.systemQuantity === null
                      ? 'Ainda não lançado'
                      : formatNumber(item.systemQuantity)}
                  </p>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
