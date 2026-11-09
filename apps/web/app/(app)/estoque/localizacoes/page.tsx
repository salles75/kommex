'use client';

import { IconMapPin, IconPencil, IconPlus } from '@tabler/icons-react';
import { useCallback, useMemo, useState } from 'react';

import { InventoryNav } from '@/components/layout/inventory-nav';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, InlineAlert, LoadingState } from '@/components/ui/feedback';
import { Field, Input, Select } from '@/components/ui/fields';
import { Modal } from '@/components/ui/modal';
import { Badge, Card, PageHeader } from '@/components/ui/page';
import { usePermission } from '@/lib/access';
import { apiFetch, normalizeLocations, normalizeWarehouses } from '@/lib/api';
import { codigoEndereco } from '@/lib/form-utils';
import { formatLocationOccupancy, humanizeStatus } from '@/lib/format';
import type { WarehouseLocationView, WarehouseView } from '@/lib/types';
import { useResource } from '@/lib/use-resource';
import { describeFailure } from '@/lib/failure';

interface LocationResource {
  locations: WarehouseLocationView[];
  warehouses: WarehouseView[];
}

export default function LocationsPage(): React.ReactNode {
  const locationWrite = usePermission('inventory.locations.write');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<WarehouseLocationView | null>(null);
  const [warehouseFilter, setWarehouseFilter] = useState('ALL');
  const loader = useCallback(async (): Promise<LocationResource> => {
    const [locationsPayload, warehousesPayload] = await Promise.all([
      apiFetch('inventory/locations'),
      apiFetch('inventory/warehouses'),
    ]);
    return {
      locations: normalizeLocations(locationsPayload),
      warehouses: normalizeWarehouses(warehousesPayload).filter((warehouse) => warehouse.active),
    };
  }, []);
  const { data, error, loading, reload } = useResource(loader, { key: 'screen:locations', tags: ['inventory'] });
  const filtered = useMemo(
    () =>
      (data?.locations ?? []).filter(
        (location) => warehouseFilter === 'ALL' || location.warehouseId === warehouseFilter,
      ),
    [data, warehouseFilter],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Localizações"
        description="Endereço no depósito. Vários produtos podem ocupar a mesma prateleira se ela for compartilhada e ainda tiver espaço."
        actions={
          locationWrite.allowed ? (
          <Button onClick={() => setModalOpen(true)}>
            <IconPlus className="size-4" />
            Nova localização
          </Button>
          ) : null
        }
      />
      <InventoryNav />
      <Card>
        <div className="grid gap-3 border-b p-4 sm:p-5 lg:grid-cols-[16rem_auto] lg:items-end">
          <div>
            <label htmlFor="location-warehouse" className="mb-1.5 block text-sm font-medium">
              Depósito
            </label>
            <Select
              id="location-warehouse"
              value={warehouseFilter}
              onChange={(event) => setWarehouseFilter(event.target.value)}
            >
              <option value="ALL">Todos os depósitos</option>
              {(data?.warehouses ?? []).map((warehouse) => (
                <option key={warehouse.id} value={warehouse.id}>
                  {warehouse.name}
                </option>
              ))}
            </Select>
          </div>
          <p className="pb-2 text-sm text-muted">
            {filtered.length} {filtered.length === 1 ? 'local' : 'locais'}
          </p>
        </div>
        {loading ? <LoadingState label="Carregando localizações..." /> : null}
        {error ? <ErrorState message={error} onRetry={reload} /> : null}
        {data && !data.locations.length ? (
          <EmptyState
            title="Nenhuma localização cadastrada"
            message="Cadastre corredor, estante e prateleira. A ocupação é opcional: exclusiva (um produto) ou compartilhada com capacidade."
            action={
              locationWrite.allowed ? (
              <Button onClick={() => setModalOpen(true)}>
                <IconMapPin className="size-4" />
                Cadastrar localização
              </Button>
              ) : undefined
            }
          />
        ) : null}
        {filtered.length ? (
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="bg-surface-subtle text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th className="px-5 py-3 font-semibold">Código</th>
                  <th className="px-5 py-3 font-semibold">Nome</th>
                  <th className="px-5 py-3 font-semibold">Depósito</th>
                  <th className="px-5 py-3 font-semibold">Tipo</th>
                  <th className="px-5 py-3 font-semibold">Ocupação</th>
                  <th className="px-5 py-3 font-semibold">Endereço</th>
                  <th className="px-5 py-3 font-semibold">Status</th>
                  <th className="px-5 py-3 text-right font-semibold">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {filtered.map((location) => (
                  <tr key={location.id} className="hover:bg-surface-subtle">
                    <td className="px-5 py-4 font-mono font-medium">{location.code}</td>
                    <td className="px-5 py-4">{location.name}</td>
                    <td className="px-5 py-4 text-muted">{location.warehouseName}</td>
                    <td className="px-5 py-4">{humanizeStatus(location.storageType)}</td>
                    <td className="px-5 py-4 text-muted">{formatLocationOccupancy(location)}</td>
                    <td className="px-5 py-4 text-muted">
                      {[location.aisle, location.rack, location.shelf, location.bin]
                        .filter(Boolean)
                        .join(' · ') || '—'}
                    </td>
                    <td className="px-5 py-4">
                      <Badge tone={location.active ? 'success' : 'neutral'}>
                        {location.isDefault ? 'Padrão' : location.active ? 'Ativa' : 'Inativa'}
                      </Badge>
                    </td>
                    <td className="px-5 py-4 text-right">
                      {locationWrite.allowed ? (
                      <Button
                        variant="ghost"
                        className="min-h-9 px-3"
                        onClick={() => setEditing(location)}
                      >
                        <IconPencil className="size-4" />
                        Editar
                      </Button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
        {filtered.length ? (
          <div className="divide-y md:hidden">
            {filtered.map((location) => (
              <article key={location.id} className="flex items-start justify-between gap-3 p-4">
                <div>
                  <p className="font-semibold">{location.name}</p>
                  <p className="text-sm text-muted">
                    {location.code} · {location.warehouseName} ·{' '}
                    {humanizeStatus(location.storageType)}
                  </p>
                  <p className="mt-1 text-xs text-muted">{formatLocationOccupancy(location)}</p>
                </div>
                {locationWrite.allowed ? (
                <Button
                  variant="ghost"
                  className="size-10 px-0"
                  aria-label={`Editar ${location.name}`}
                  onClick={() => setEditing(location)}
                >
                  <IconPencil className="size-4" />
                </Button>
                ) : null}
              </article>
            ))}
          </div>
        ) : null}
      </Card>
      <LocationForm
        key={editing?.id ?? (modalOpen ? 'new' : 'closed')}
        open={modalOpen || editing !== null}
        location={editing}
        warehouses={data?.warehouses ?? []}
        onClose={() => {
          setModalOpen(false);
          setEditing(null);
        }}
        onCreated={() => {
          setModalOpen(false);
          setEditing(null);
          reload();
        }}
      />
    </div>
  );
}

function LocationForm({
  open,
  location,
  warehouses,
  onClose,
  onCreated,
}: {
  open: boolean;
  location: WarehouseLocationView | null;
  warehouses: WarehouseView[];
  onClose: () => void;
  onCreated: () => void;
}): React.ReactNode {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [occupancyMode, setOccupancyMode] = useState<'SHARED' | 'EXCLUSIVE'>(
    location?.occupancyMode ?? 'SHARED',
  );
  const [codeTouched, setCodeTouched] = useState(Boolean(location));
  const [code, setCode] = useState(location?.code ?? '');
  const [aisle, setAisle] = useState(location?.aisle ?? '');
  const [rack, setRack] = useState(location?.rack ?? '');
  const [shelf, setShelf] = useState(location?.shelf ?? '');
  const [bin, setBin] = useState(location?.bin ?? '');

  function updateAddress(
    next: Partial<{ aisle: string; rack: string; shelf: string; bin: string }>,
  ) {
    const parts = { aisle, rack, shelf, bin, ...next };
    setAisle(parts.aisle);
    setRack(parts.rack);
    setShelf(parts.shelf);
    setBin(parts.bin);
    if (!codeTouched) {
      setCode(codigoEndereco(parts.aisle, parts.rack, parts.shelf, parts.bin));
    }
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    const form = new FormData(event.currentTarget);
    const capacity = String(form.get('capacityQuantity') ?? '').trim();
    try {
      await apiFetch(location ? `inventory/locations/${encodeURIComponent(location.id)}` : 'inventory/locations', {
        method: location ? 'PATCH' : 'POST',
        body: JSON.stringify({
          ...(location ? {} : { warehouseId: String(form.get('warehouseId') ?? '') }),
          code: code.trim(),
          name: String(form.get('name') ?? '').trim(),
          storageType: String(form.get('storageType') ?? 'GENERAL'),
          occupancyMode,
          capacityQuantity: occupancyMode === 'SHARED' && capacity ? Number(capacity) : null,
          aisle: aisle.trim() || null,
          rack: rack.trim() || null,
          shelf: shelf.trim() || null,
          bin: bin.trim() || null,
          isDefault: form.get('isDefault') === 'on',
          active: form.get('active') === 'on',
        }),
      });
      onCreated();
    } catch (caught) {
      setError(
        describeFailure(caught, 'Não foi possível salvar a localização.',)
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open={open}
      title={location ? 'Editar localização' : 'Nova localização'}
      description="O código da etiqueta sai de rua, bloco, prateleira e nível. Exemplo: RUA-01-A-03-N2."
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button type="submit" form="location-form" disabled={submitting || !warehouses.length}>
            {submitting ? 'Salvando...' : location ? 'Salvar alterações' : 'Cadastrar'}
          </Button>
        </>
      }
    >
      <form id="location-form" className="space-y-5" onSubmit={submit}>
        {error ? <InlineAlert>{error}</InlineAlert> : null}
        <section className="grid gap-5 rounded-xl border border-border p-3 sm:grid-cols-2">
          <h3 className="text-sm font-semibold sm:col-span-2">Identificação</h3>
        <div className="sm:col-span-2">
        <Field id="location-warehouse-field" label="Depósito" required>
          <Select
            id="location-warehouse-field"
            name="warehouseId"
            required
            defaultValue={location?.warehouseId ?? ''}
            disabled={Boolean(location)}
          >
            <option value="">Selecione</option>
            {warehouses.map((warehouse) => (
              <option key={warehouse.id} value={warehouse.id}>
                {warehouse.name}
              </option>
            ))}
          </Select>
        </Field>
        </div>
          <Field
            id="location-code"
            label="Código"
            required
            hint="É o código de barras da etiqueta colada na prateleira."
          >
            <Input
              id="location-code"
              name="code"
              required
              placeholder="RUA-01-A-03-N2"
              value={code}
              onChange={(event) => {
                setCodeTouched(true);
                setCode(event.target.value);
              }}
            />
          </Field>
          <Field id="location-name" label="Nome" required>
            <Input
              id="location-name"
              name="name"
              required
              placeholder="Picking frente de caixa"
              defaultValue={location?.name ?? ''}
            />
          </Field>
        </section>
        <section className="grid gap-5 rounded-xl border border-border p-3">
          <h3 className="text-sm font-semibold">Guarda</h3>
        <Field id="location-type" label="Tipo de estocagem" required>
          <Select
            id="location-type"
            name="storageType"
            defaultValue={location?.storageType ?? 'GENERAL'}
          >
            <option value="GENERAL">Geral</option>
            <option value="PICKING">Picking</option>
            <option value="BULK">Armazenagem</option>
            <option value="RECEIVING">Recebimento</option>
            <option value="QUARANTINE">Quarentena</option>
            <option value="RETURNS">Devoluções</option>
            <option value="COLD">Refrigerado</option>
            <option value="HIGH_VALUE">Alto valor</option>
          </Select>
        </Field>
        <Field
          id="location-occupancy"
          label="Ocupação"
          hint={
            occupancyMode === 'EXCLUSIVE'
              ? 'Um produto por vez. Se a prateleira esvaziar, outro item pode ocupar.'
              : 'Vários produtos no mesmo endereço. Capacidade é opcional.'
          }
        >
          <Select
            id="location-occupancy"
            value={occupancyMode}
            onChange={(event) =>
              setOccupancyMode(event.target.value === 'EXCLUSIVE' ? 'EXCLUSIVE' : 'SHARED')
            }
          >
            <option value="SHARED">Compartilhada (vários produtos)</option>
            <option value="EXCLUSIVE">Exclusiva (um produto por vez)</option>
          </Select>
        </Field>
        {occupancyMode === 'SHARED' ? (
          <Field
            id="location-capacity"
            label="Capacidade"
            hint="Opcional. Quantidade máxima na prateleira. Vazio = sem limite."
          >
            <Input
              id="location-capacity"
              name="capacityQuantity"
              type="number"
              min="0.001"
              step="0.001"
              placeholder="Ex.: 50"
              defaultValue={location?.capacityQuantity ?? ''}
            />
          </Field>
        ) : null}
        </section>
        <section className="grid gap-5 rounded-xl border border-border p-3 sm:grid-cols-2">
          <h3 className="text-sm font-semibold sm:col-span-2">Posição no depósito</h3>
          <Field id="location-aisle" label="Rua">
            <Input
              id="location-aisle"
              name="aisle"
              placeholder="01"
              value={aisle}
              onChange={(event) => updateAddress({ aisle: event.target.value })}
            />
          </Field>
          <Field id="location-rack" label="Bloco">
            <Input
              id="location-rack"
              name="rack"
              placeholder="A"
              value={rack}
              onChange={(event) => updateAddress({ rack: event.target.value })}
            />
          </Field>
          <Field id="location-shelf" label="Prateleira">
            <Input
              id="location-shelf"
              name="shelf"
              placeholder="03"
              value={shelf}
              onChange={(event) => updateAddress({ shelf: event.target.value })}
            />
          </Field>
          <Field id="location-bin" label="Nível">
            <Input
              id="location-bin"
              name="bin"
              placeholder="2"
              value={bin}
              onChange={(event) => updateAddress({ bin: event.target.value })}
            />
          </Field>
        </section>
        <label className="flex min-h-11 items-center gap-3 rounded-lg border px-3 text-sm font-medium">
          <input
            name="isDefault"
            type="checkbox"
            defaultChecked={location?.isDefault ?? false}
            className="size-4 accent-primary"
          />
          Local padrão do depósito
        </label>
        <label className="flex min-h-11 items-center gap-3 rounded-lg border px-3 text-sm font-medium">
          <input
            name="active"
            type="checkbox"
            defaultChecked={location?.active ?? true}
            className="size-4 accent-primary"
          />
          Localização ativa
        </label>
      </form>
    </Modal>
  );
}
