'use client';

import {
  IconAlertTriangle,
  IconArrowBarToDown,
  IconArrowsLeftRight,
  IconBoxMultiple,
  IconPackageExport,
  IconPlus,
  IconBuildingWarehouse,
} from '@tabler/icons-react';
import Link from 'next/link';
import { useCallback, useMemo, useState } from 'react';

import { InventoryNav } from '@/components/layout/inventory-nav';
import { usePermission } from '@/lib/access';
import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/fields';
import { CountLabel, EmptyState, ErrorState, InlineAlert, LoadingState } from '@/components/ui/feedback';
import { ListToolbar } from '@/components/ui/list-toolbar';
import { Modal } from '@/components/ui/modal';
import { Badge, Card, PageHeader, StickyPageLayout } from '@/components/ui/page';
import { apiFetch } from '@/lib/api';
import { createIdempotencyKey } from '@/lib/idempotency';
import type { CreateInventoryMovementRequest } from '@/lib/contract-types';
import { formatLocationOccupancy, formatNumber } from '@/lib/format';
import { searchByKeywords } from '@/lib/product-search';
import { loadStock, stockResource } from '@/lib/screen-data';
import type { ProductView, StockView, WarehouseLocationView } from '@/lib/types';
import { useResource } from '@/lib/use-resource';
import { useRenderWindow } from '@/components/ui/render-window';
import { describeFailure } from '@/lib/failure';

function addressText(item: StockView): Array<string | null> {
  return [
    item.locationCode,
    item.locationName,
    item.locationAisle,
    item.locationRack,
    item.locationShelf,
    item.locationBin,
  ];
}

function formatStockAddress(item: StockView): string {
  const place = [item.locationAisle, item.locationRack, item.locationShelf, item.locationBin]
    .filter((part): part is string => Boolean(part))
    .join('-');
  const code = item.locationCode;
  const name = item.locationName && item.locationName !== code ? item.locationName : null;
  const head = [code, name].filter(Boolean).join(' · ');
  if (head && place && place !== code) return `${head} · ${place}`;
  return head || place || 'Sem endereço';
}

export default function InventoryPage(): React.ReactNode {
  const importNfe = usePermission('purchases.nfe.import');
  const [modalOpen, setModalOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [address, setAddress] = useState('');
  const [warehouseFilter, setWarehouseFilter] = useState('ALL');
  const [situation, setSituation] = useState('ALL');
  const loader = useCallback(() => loadStock(), []);
  const { data, error, loading, reload } = useResource(loader, stockResource);
  const canAdjust = data?.canAdjust ?? false;
  const warehouses = data?.warehouses ?? [];
  const filtered = useMemo(
    () =>
      searchByKeywords(
        searchByKeywords(
          (data?.stock ?? []).filter((item) => {
            const low = item.minimumQuantity !== null && item.quantity <= item.minimumQuantity;
            return (
              (warehouseFilter === 'ALL' || item.warehouseId === warehouseFilter) &&
              (situation === 'ALL' || (situation === 'LOW' ? low : !low))
            );
          }),
          search,
          (item) => [item.productName, item.sku, ...addressText(item)],
        ),
        address,
        addressText,
      ),
    [address, data, search, situation, warehouseFilter],
  );
  const { visible, sentinel } = useRenderWindow(filtered);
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
            actions={
              <>
                {importNfe.allowed ? (
                <Button variant="secondary" asChild>
                  <Link href="/compras/importar-nfe">
                    <IconArrowBarToDown className="size-4" />
                    Importar NF-e
                  </Link>
                </Button>
                ) : null}
                <Button variant="secondary" asChild>
                  <Link href="/estoque/transferencias">
                    <IconArrowsLeftRight className="size-4" />
                    Transferências
                  </Link>
                </Button>
                <Button onClick={() => setModalOpen(true)}>
                  <IconPlus className="size-4" />
                  Nova movimentação
                </Button>
              </>
            }
          />
          <InventoryNav />
        </>
      }
      toolbar={
        <ListToolbar
          searchId="stock-search"
          searchPlaceholder="Nome, SKU ou endereço"
          searchValue={search}
          onSearchChange={setSearch}
          extraSearch={{
            id: 'stock-address',
            placeholder: 'Endereço da peça',
            value: address,
            onChange: setAddress,
          }}
          filters={[
            {
              id: 'stock-warehouse',
              value: warehouseFilter,
              onChange: setWarehouseFilter,
              className: 'w-[13.5rem] max-w-full shrink-0',
              options: [
                { value: 'ALL', label: 'Todos os depósitos' },
                ...warehouses.map((w) => ({ value: w.id, label: w.name })),
              ],
            },
            {
              id: 'stock-situation',
              value: situation,
              onChange: setSituation,
              className: 'w-[11rem] max-w-full shrink-0',
              options: [
                { value: 'ALL', label: 'Todas' },
                { value: 'REGULAR', label: 'Regular' },
                { value: 'LOW', label: 'Estoque baixo' },
              ],
            },
          ]}
          count={<CountLabel loading={loading} value={filtered.length} singular="saldo" plural="saldos" />}
        />
      }
    >
      {data ? (
        <div className="mb-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <InventoryMetric label="Saldo total" value={formatNumber(totalQuantity)} icon={IconBoxMultiple} />
          <InventoryMetric
            label="Reservado"
            value={formatNumber(reservedQuantity)}
            icon={IconPackageExport}
            attention={reservedQuantity > 0}
          />
          <InventoryMetric
            label="Itens monitorados"
            value={formatNumber(data.stock.length)}
            icon={IconPackageExport}
          />
          <InventoryMetric
            label="Estoque baixo"
            value={formatNumber(lowCount)}
            icon={IconAlertTriangle}
            attention={lowCount > 0}
          />
          <InventoryMetric
            label="Depósitos"
            value={formatNumber(warehouses.length)}
            icon={IconBuildingWarehouse}
          />
        </div>
      ) : null}

      <Card>
        {loading ? <LoadingState label="Carregando estoque..." /> : null}
        {error ? <ErrorState message={error} onRetry={reload} /> : null}
        {data && !data.stock.length ? (
          <EmptyState
            title="Nenhum saldo encontrado"
            message="Registre uma movimentação para iniciar o controle de estoque."
            action={
              <Button onClick={() => setModalOpen(true)}>
                <IconArrowBarToDown className="size-4" />
                Registrar movimentação
              </Button>
            }
          />
        ) : null}
        {data?.stock.length && !filtered.length ? (
          <EmptyState
            title="Nenhum saldo encontrado"
            message="Revise o produto, o endereço, o depósito ou a situação."
          />
        ) : null}
        {data?.stock.length ? (
          <>
            <div className="divide-y md:hidden">
              {visible.map((item) => {
                const low = item.minimumQuantity !== null && item.quantity <= item.minimumQuantity;
                return (
                  <article key={item.id} className="p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h2 className="font-semibold">{item.productName}</h2>
                        <p className="text-sm text-muted">
                          {item.sku ?? 'Código não informado'} · {item.warehouseName}
                          {` · ${formatStockAddress(item)}`}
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
                <thead className="sticky top-0 z-10 bg-surface-subtle text-xs font-medium uppercase tracking-wide text-muted">
                  <tr>
                    <th className="px-3 py-2">Produto</th>
                    <th className="px-3 py-2">Depósito</th>
                    <th className="px-3 py-2">Endereço WMS</th>
                    <th className="px-3 py-2 text-right">Físico</th>
                    <th className="px-3 py-2 text-right">Reservado</th>
                    <th className="px-3 py-2 text-right">Disponível</th>
                    <th className="px-3 py-2 text-right">Mínimo</th>
                    <th className="px-3 py-2">Situação</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {visible.map((item) => {
                    const low =
                      item.minimumQuantity !== null && item.quantity <= item.minimumQuantity;
                    return (
                      <tr key={item.id} className="transition-colors hover:bg-surface-subtle">
                        <td className="px-3 py-2">
                          <div className="flex items-center gap-2">
                            <span className="rounded-md p-1.5 text-muted">
                              <IconBoxMultiple className="size-4" />
                            </span>
                            <div>
                              <p className="font-medium">{item.productName}</p>
                              <p className="text-xs text-muted">{item.sku ?? 'SKU não informado'}</p>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-2 text-muted">{item.warehouseName}</td>
                        <td className="px-3 py-2 text-muted">
                          {formatStockAddress(item)}
                        </td>
                        <td className="px-3 py-2 text-right font-semibold tabular-nums">
                          {formatNumber(item.quantity)}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-muted">
                          {formatNumber(item.reservedQuantity)}
                        </td>
                        <td className="px-3 py-2 text-right font-semibold tabular-nums">
                          {formatNumber(item.availableQuantity)}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-muted">
                          {formatNumber(item.minimumQuantity)}
                          {item.minimumStockSource === 'AUTOMATIC' ? (
                            <span className="mt-1 block text-xs">auto</span>
                          ) : null}
                        </td>
                        <td className="px-3 py-2">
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
      {sentinel}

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
  icon: typeof IconBoxMultiple;
  attention?: boolean;
}): React.ReactNode {
  return (
    <Card className="p-4">
      <div className="flex items-center gap-2">
        <span
          className={
            attention
              ? 'grid size-8 place-items-center rounded-lg bg-warning-soft text-warning'
              : 'grid size-8 place-items-center rounded-lg bg-primary-soft text-primary'
          }
        >
          <Icon className="size-4" />
        </span>
        <p className="text-xs font-medium text-muted">{label}</p>
      </div>
      <p className="mt-3 text-xl font-semibold tracking-tight tabular-nums">{value}</p>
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
      idempotencyKey: createIdempotencyKey(),
    };

    try {
      await apiFetch('inventory/movements', {
        method: 'POST',
        body: JSON.stringify(input),
      });
      onCreated();
    } catch (caught) {
      setError(
        describeFailure(caught, 'Não foi possível registrar a movimentação.',)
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
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button type="submit" form="movement-form" disabled={submitting || !products.length}>
            {submitting ? 'Registrando...' : 'Registrar movimentação'}
          </Button>
        </>
      }
    >
      <form id="movement-form" className="space-y-5" onSubmit={submit}>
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
          Se esta tela for enviada de novo, o movimento não entra duas vezes.
        </p>
      </form>
    </Modal>
  );
}
