'use client';

import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowLeftRight,
  Boxes,
  PackageCheck,
  Plus,
  Search,
  Warehouse,
} from 'lucide-react';
import Link from 'next/link';
import { useCallback, useMemo, useState } from 'react';

import { InventoryNav } from '@/components/layout/inventory-nav';
import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/fields';
import { EmptyState, ErrorState, InlineAlert, LoadingState } from '@/components/ui/feedback';
import { Modal } from '@/components/ui/modal';
import { Badge, Card, PageHeader, StickyPageLayout } from '@/components/ui/page';
import {
  apiFetch,
  canSession,
  normalizeLocations,
  normalizeProducts,
  normalizeSession,
  normalizeStock,
  normalizeWarehouses,
} from '@/lib/api';
import type { CreateInventoryMovementRequest } from '@/lib/contract-types';
import { formatLocationOccupancy, formatNumber } from '@/lib/format';
import type { ProductView, StockView, WarehouseLocationView, WarehouseView } from '@/lib/types';
import { useResource } from '@/lib/use-resource';

interface StockResource {
  stock: StockView[];
  products: ProductView[];
  warehouses: WarehouseView[];
  locations: WarehouseLocationView[];
  canAdjust: boolean;
}

export default function InventoryPage(): React.ReactNode {
  const [modalOpen, setModalOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [warehouseFilter, setWarehouseFilter] = useState('ALL');
  const [situation, setSituation] = useState('ALL');
  const loader = useCallback(async (): Promise<StockResource> => {
    const [stockPayload, productPayload, warehousesPayload, locationsPayload, sessionResponse] =
      await Promise.all([
        apiFetch('inventory/stock'),
        apiFetch('products'),
        apiFetch('inventory/warehouses'),
        apiFetch('inventory/locations'),
        fetch('/api/auth/session', { cache: 'no-store' }),
      ]);
    const products = normalizeProducts(productPayload);
    const sessionPayload = (await sessionResponse.json()) as unknown;
    return {
      stock: normalizeStock(stockPayload),
      products,
      warehouses: normalizeWarehouses(warehousesPayload).filter((warehouse) => warehouse.active),
      locations: normalizeLocations(locationsPayload).filter((location) => location.active),
      canAdjust: sessionResponse.ok
        ? canSession(normalizeSession(sessionPayload), 'inventory.adjust')
        : false,
    };
  }, []);
  const { data, error, loading, reload } = useResource(loader);
  const canAdjust = data?.canAdjust ?? false;
  const warehouses = data?.warehouses ?? [];
  const filtered = useMemo(
    () =>
      (data?.stock ?? []).filter((item) => {
        const low = item.minimumQuantity !== null && item.quantity <= item.minimumQuantity;
        const term = search.trim().toLocaleLowerCase('pt-BR');
        return (
          (!term ||
            [item.productName, item.sku]
              .filter(Boolean)
              .some((value) => value?.toLocaleLowerCase('pt-BR').includes(term))) &&
          (warehouseFilter === 'ALL' || item.warehouseId === warehouseFilter) &&
          (situation === 'ALL' || (situation === 'LOW' ? low : !low))
        );
      }),
    [data, search, situation, warehouseFilter],
  );
  const totalQuantity = data?.stock.reduce((sum, item) => sum + item.quantity, 0) ?? 0;
  const reservedQuantity = data?.stock.reduce((sum, item) => sum + item.reservedQuantity, 0) ?? 0;
  const lowCount =
    data?.stock.filter(
      (item) => item.minimumQuantity !== null && item.quantity <= item.minimumQuantity,
    ).length ?? 0;

  return (
    <StickyPageLayout
      header={
        <>
          <PageHeader
            title="Estoque"
            description="Consulte saldos, reservas, endereços e o mínimo calculado pelas vendas."
            actions={
              <>
                <Button variant="secondary" asChild>
                  <Link href="/compras/importar-nfe">
                    <ArrowDownToLine className="size-4" />
                    Importar NF-e
                  </Link>
                </Button>
                <Button variant="secondary" asChild>
                  <Link href="/estoque/transferencias">
                    <ArrowLeftRight className="size-4" />
                    Transferências
                  </Link>
                </Button>
                <Button onClick={() => setModalOpen(true)}>
                  <Plus className="size-4" />
                  Nova movimentação
                </Button>
              </>
            }
          />
          <InventoryNav />
          {data?.stock.length ? (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <InventoryMetric
                label="Saldo total"
                value={formatNumber(totalQuantity)}
                icon={Boxes}
              />
              <InventoryMetric
                label="Reservado"
                value={formatNumber(reservedQuantity)}
                icon={PackageCheck}
                attention={reservedQuantity > 0}
              />
              <InventoryMetric
                label="Itens monitorados"
                value={formatNumber(data.stock.length)}
                icon={PackageCheck}
              />
              <InventoryMetric
                label="Estoque baixo"
                value={formatNumber(lowCount)}
                icon={AlertTriangle}
                attention={lowCount > 0}
              />
              <InventoryMetric
                label="Depósitos"
                value={formatNumber(warehouses.length)}
                icon={Warehouse}
              />
            </div>
          ) : null}
        </>
      }
      toolbar={
        <Card>
          <div className="flex flex-wrap items-end gap-2 p-3 sm:p-4">
            <div className="min-w-0 flex-1" style={{ minWidth: '16rem' }}>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
                <Input
                  id="stock-search"
                  type="search"
                  className="pl-9"
                  placeholder="Buscar: nome ou SKU"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </div>
            </div>
            <Select
              id="stock-warehouse"
              value={warehouseFilter}
              onChange={(event) => setWarehouseFilter(event.target.value)}
              className="w-44"
            >
              <option value="ALL">Todos os depósitos</option>
              {warehouses.map((warehouse) => (
                <option key={warehouse.id} value={warehouse.id}>
                  {warehouse.name}
                </option>
              ))}
            </Select>
            <Select
              id="stock-situation"
              value={situation}
              onChange={(event) => setSituation(event.target.value)}
              className="w-36"
            >
              <option value="ALL">Todas</option>
              <option value="REGULAR">Regular</option>
              <option value="LOW">Estoque baixo</option>
            </Select>
            <p className="min-w-fit text-sm text-muted" aria-live="polite">
              {filtered.length} {filtered.length === 1 ? 'saldo' : 'saldos'}
            </p>
          </div>
        </Card>
      }
    >
      <Card>
        {loading ? <LoadingState label="Carregando estoque..." /> : null}
        {error ? <ErrorState message={error} onRetry={reload} /> : null}
        {data && !data.stock.length ? (
          <EmptyState
            title="Nenhum saldo encontrado"
            message="Registre uma movimentação para iniciar o controle de estoque."
            action={
              <Button onClick={() => setModalOpen(true)}>
                <ArrowDownToLine className="size-4" />
                Registrar movimentação
              </Button>
            }
          />
        ) : null}
        {data?.stock.length && !filtered.length ? (
          <EmptyState
            title="Nenhum saldo encontrado"
            message="Revise o produto, depósito ou situação selecionada."
          />
        ) : null}
        {data?.stock.length ? (
          <>
            <div className="divide-y md:hidden">
              {filtered.map((item) => {
                const low = item.minimumQuantity !== null && item.quantity <= item.minimumQuantity;
                return (
                  <article key={item.id} className="p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h2 className="font-semibold">{item.productName}</h2>
                        <p className="text-sm text-muted">
                          {item.sku ?? 'Código não informado'} · {item.warehouseName}
                          {item.locationCode ? ` · ${item.locationCode}` : ''}
                        </p>
                      </div>
                      <Badge tone={low ? 'warning' : 'success'}>
                        {low ? 'Estoque baixo' : 'Regular'}
                      </Badge>
                    </div>
                    <div className="mt-4 grid grid-cols-3 gap-3 rounded-lg bg-surface-subtle p-3 text-sm">
                      <div>
                        <p className="text-xs text-muted">Físico</p>
                        <p className="mt-1 font-semibold tabular-nums">
                          {formatNumber(item.quantity)}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-muted">Reservado</p>
                        <p className="mt-1 font-semibold tabular-nums">
                          {formatNumber(item.reservedQuantity)}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-muted">Disponível</p>
                        <p className="mt-1 font-semibold tabular-nums">
                          {formatNumber(item.availableQuantity)}
                        </p>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead className="bg-surface-subtle text-xs uppercase tracking-wide text-muted">
                  <tr>
                    <th className="px-5 py-3 font-semibold">Produto</th>
                    <th className="px-5 py-3 font-semibold">Depósito</th>
                    <th className="px-5 py-3 font-semibold">Local</th>
                    <th className="px-5 py-3 text-right font-semibold">Físico</th>
                    <th className="px-5 py-3 text-right font-semibold">Reservado</th>
                    <th className="px-5 py-3 text-right font-semibold">Disponível</th>
                    <th className="px-5 py-3 text-right font-semibold">Mínimo</th>
                    <th className="px-5 py-3 font-semibold">Situação</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {filtered.map((item) => {
                    const low =
                      item.minimumQuantity !== null && item.quantity <= item.minimumQuantity;
                    return (
                      <tr key={item.id} className="hover:bg-surface-subtle">
                        <td className="px-5 py-4">
                          <div className="flex items-center gap-3">
                            <span className="rounded-lg bg-primary-soft p-2 text-primary">
                              <Boxes className="size-4" />
                            </span>
                            <div>
                              <p className="font-medium">{item.productName}</p>
                              <p className="text-muted">{item.sku ?? 'SKU não informado'}</p>
                            </div>
                          </div>
                        </td>
                        <td className="px-5 py-4 text-muted">{item.warehouseName}</td>
                        <td className="px-5 py-4 text-muted">
                          {item.locationCode
                            ? `${item.locationCode}${item.locationName ? ` · ${item.locationName}` : ''}`
                            : 'Sem endereço'}
                        </td>
                        <td className="px-5 py-4 text-right font-semibold tabular-nums">
                          {formatNumber(item.quantity)}
                        </td>
                        <td className="px-5 py-4 text-right tabular-nums text-muted">
                          {formatNumber(item.reservedQuantity)}
                        </td>
                        <td className="px-5 py-4 text-right font-semibold tabular-nums">
                          {formatNumber(item.availableQuantity)}
                        </td>
                        <td className="px-5 py-4 text-right tabular-nums text-muted">
                          {formatNumber(item.minimumQuantity)}
                          {item.minimumStockSource === 'AUTOMATIC' ? (
                            <span className="mt-1 block text-xs">auto</span>
                          ) : null}
                        </td>
                        <td className="px-5 py-4">
                          <Badge tone={low ? 'warning' : 'success'}>
                            {low ? 'Estoque baixo' : 'Regular'}
                          </Badge>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        ) : null}
      </Card>

      <MovementForm
        open={modalOpen}
        products={data?.products ?? []}
        warehouses={warehouses}
        locations={data?.locations ?? []}
        canAdjust={canAdjust}
        onClose={() => setModalOpen(false)}
        onCreated={() => {
          setModalOpen(false);
          reload();
        }}
      />
    </StickyPageLayout>
  );
}

function InventoryMetric({
  label,
  value,
  icon: Icon,
  attention,
}: {
  label: string;
  value: string;
  icon: typeof Boxes;
  attention?: boolean;
}): React.ReactNode {
  return (
    <Card className="p-4">
      <span
        className={
          attention
            ? 'inline-flex rounded-lg bg-warning-soft p-2.5 text-warning'
            : 'inline-flex rounded-lg bg-primary-soft p-2.5 text-primary'
        }
      >
        <Icon className="size-5" />
      </span>
      <p className="mt-3 text-sm text-muted">{label}</p>
      <p className="mt-1 text-2xl font-semibold">{value}</p>
    </Card>
  );
}

function MovementForm({
  open,
  products,
  warehouses,
  locations,
  canAdjust,
  onClose,
  onCreated,
}: {
  open: boolean;
  products: ProductView[];
  warehouses: Array<{ id: string; name: string }>;
  locations: WarehouseLocationView[];
  canAdjust: boolean;
  onClose: () => void;
  onCreated: () => void;
}): React.ReactNode {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warehouseId, setWarehouseId] = useState(warehouses[0]?.id ?? '');
  const selectedWarehouseId = warehouses.some((warehouse) => warehouse.id === warehouseId)
    ? warehouseId
    : (warehouses[0]?.id ?? '');
  const warehouseLocations = locations.filter(
    (location) => location.warehouseId === selectedWarehouseId,
  );

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    const form = new FormData(event.currentTarget);
    const locationId = String(form.get('locationId') ?? '').trim();
    const input: CreateInventoryMovementRequest = {
      productId: String(form.get('productId') ?? ''),
      warehouseId: String(form.get('warehouseId') ?? ''),
      ...(locationId ? { locationId } : {}),
      type: String(form.get('type') ?? 'RECEIPT') as CreateInventoryMovementRequest['type'],
      quantity: Number(form.get('quantity')),
      reason: String(form.get('reason') ?? '').trim(),
      idempotencyKey: crypto.randomUUID(),
    };

    try {
      await apiFetch('inventory/movements', {
        method: 'POST',
        body: JSON.stringify(input),
      });
      onCreated();
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : 'Não foi possível registrar a movimentação.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open={open}
      title="Nova movimentação"
      description={
        canAdjust
          ? 'Recebimento adiciona saldo; ajuste define uma correção positiva ou negativa. O endereço é opcional e pode ser sugerido automaticamente.'
          : 'Recebimento adiciona saldo. Ajuste de estoque exige permissão de administrador.'
      }
      onClose={onClose}
    >
      <form className="space-y-5" onSubmit={submit}>
        {error ? <InlineAlert>{error}</InlineAlert> : null}
        <Field id="movement-product" label="Produto" required>
          <Select id="movement-product" name="productId" required>
            <option value="">Selecione um produto</option>
            {products.map((product) => (
              <option key={product.id} value={product.id}>
                {product.name}
                {product.sku ? ` — ${product.sku}` : ''}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="movement-warehouse" label="Depósito" required>
          <Select
            id="movement-warehouse"
            name="warehouseId"
            value={selectedWarehouseId}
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
        <Field
          id="movement-location"
          label="Localização"
          hint="Opcional. Se vazio no recebimento, o sistema sugere um endereço com espaço. Prateleira exclusiva só aceita outro produto quando estiver vazia."
        >
          <Select id="movement-location" name="locationId">
            <option value="">Sugerir automaticamente</option>
            {warehouseLocations.map((location) => (
              <option key={location.id} value={location.id}>
                {location.code} — {location.name} · {formatLocationOccupancy(location)}
              </option>
            ))}
          </Select>
        </Field>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field id="movement-type" label="Tipo" required>
            <Select id="movement-type" name="type" required>
              <option value="RECEIPT">Recebimento</option>
              {canAdjust ? <option value="ADJUSTMENT">Ajuste</option> : null}
            </Select>
          </Field>
          <Field id="movement-quantity" label="Quantidade" required>
            <Input
              id="movement-quantity"
              name="quantity"
              type="number"
              step="0.001"
              inputMode="decimal"
              required
            />
          </Field>
        </div>
        <Field id="movement-reason" label="Motivo" required>
          <Input id="movement-reason" name="reason" required />
        </Field>
        <p className="rounded-lg bg-surface-subtle p-3 text-xs leading-relaxed text-muted">
          Uma chave de idempotência única é gerada automaticamente para evitar duplicidade em
          reenvios desta operação.
        </p>
        <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button type="submit" disabled={submitting || !products.length}>
            {submitting ? 'Registrando...' : 'Registrar movimentação'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
