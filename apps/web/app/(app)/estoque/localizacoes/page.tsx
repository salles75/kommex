'use client';

import { MapPin, Plus } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';

import { InventoryNav } from '@/components/layout/inventory-nav';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, InlineAlert, LoadingState } from '@/components/ui/feedback';
import { Field, Input, Select } from '@/components/ui/fields';
import { Modal } from '@/components/ui/modal';
import { Badge, Card, PageHeader } from '@/components/ui/page';
import { apiFetch, normalizeLocations, normalizeWarehouses } from '@/lib/api';
import { composeLocationCode } from '@/lib/form-utils';
import { formatLocationOccupancy, humanizeStatus } from '@/lib/format';
import type { WarehouseLocationView, WarehouseView } from '@/lib/types';
import { useResource } from '@/lib/use-resource';

interface LocationResource {
  locations: WarehouseLocationView[];
  warehouses: WarehouseView[];
}

export default function LocationsPage(): React.ReactNode {
  const [modalOpen, setModalOpen] = useState(false);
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
  const { data, error, loading, reload } = useResource(loader);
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
          <Button onClick={() => setModalOpen(true)}>
            <Plus className="size-4" />
            Nova localização
          </Button>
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
              <Button onClick={() => setModalOpen(true)}>
                <MapPin className="size-4" />
                Cadastrar localização
              </Button>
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
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
        {filtered.length ? (
          <div className="divide-y md:hidden">
            {filtered.map((location) => (
              <article key={location.id} className="p-4">
                <p className="font-semibold">{location.name}</p>
                <p className="text-sm text-muted">
                  {location.code} · {location.warehouseName} ·{' '}
                  {humanizeStatus(location.storageType)}
                </p>
                <p className="mt-1 text-xs text-muted">{formatLocationOccupancy(location)}</p>
              </article>
            ))}
          </div>
        ) : null}
      </Card>
      <LocationForm
        key={modalOpen ? 'open' : 'closed'}
        open={modalOpen}
        warehouses={data?.warehouses ?? []}
        onClose={() => setModalOpen(false)}
        onCreated={() => {
          setModalOpen(false);
          reload();
        }}
      />
    </div>
  );
}

function LocationForm({
  open,
  warehouses,
  onClose,
  onCreated,
}: {
  open: boolean;
  warehouses: WarehouseView[];
  onClose: () => void;
  onCreated: () => void;
}): React.ReactNode {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [occupancyMode, setOccupancyMode] = useState<'SHARED' | 'EXCLUSIVE'>('SHARED');
  const [codeTouched, setCodeTouched] = useState(false);
  const [code, setCode] = useState('');
  const [aisle, setAisle] = useState('');
  const [rack, setRack] = useState('');
  const [shelf, setShelf] = useState('');
  const [bin, setBin] = useState('');

  function updateAddress(
    next: Partial<{ aisle: string; rack: string; shelf: string; bin: string }>,
  ) {
    const parts = { aisle, rack, shelf, bin, ...next };
    setAisle(parts.aisle);
    setRack(parts.rack);
    setShelf(parts.shelf);
    setBin(parts.bin);
    if (!codeTouched) {
      setCode(composeLocationCode(parts.aisle, parts.rack, parts.shelf, parts.bin));
    }
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    const form = new FormData(event.currentTarget);
    const capacity = String(form.get('capacityQuantity') ?? '').trim();
    try {
      await apiFetch('inventory/locations', {
        method: 'POST',
        body: JSON.stringify({
          warehouseId: String(form.get('warehouseId') ?? ''),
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
        }),
      });
      onCreated();
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : 'Não foi possível cadastrar a localização.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open={open}
      title="Nova localização"
      description="O código segue corredor-estante-prateleira, por exemplo A-01-01. Picking é o tipo de uso, não o endereço."
      onClose={onClose}
    >
      <form className="space-y-5" onSubmit={submit}>
        {error ? <InlineAlert>{error}</InlineAlert> : null}
        <Field id="location-warehouse-field" label="Depósito" required>
          <Select id="location-warehouse-field" name="warehouseId" required>
            <option value="">Selecione</option>
            {warehouses.map((warehouse) => (
              <option key={warehouse.id} value={warehouse.id}>
                {warehouse.name}
              </option>
            ))}
          </Select>
        </Field>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field
            id="location-code"
            label="Código"
            required
            hint="Gerado pelo endereço. Você pode editar."
          >
            <Input
              id="location-code"
              name="code"
              required
              placeholder="A-01-01"
              value={code}
              onChange={(event) => {
                setCodeTouched(true);
                setCode(event.target.value);
              }}
            />
          </Field>
          <Field id="location-name" label="Nome" required>
            <Input id="location-name" name="name" required placeholder="Picking frente de caixa" />
          </Field>
        </div>
        <Field id="location-type" label="Tipo de estocagem" required>
          <Select id="location-type" name="storageType" defaultValue="GENERAL">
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
            />
          </Field>
        ) : null}
        <div className="grid gap-5 sm:grid-cols-2">
          <Field id="location-aisle" label="Corredor">
            <Input
              id="location-aisle"
              name="aisle"
              placeholder="A"
              value={aisle}
              onChange={(event) => updateAddress({ aisle: event.target.value })}
            />
          </Field>
          <Field id="location-rack" label="Estante">
            <Input
              id="location-rack"
              name="rack"
              placeholder="01"
              value={rack}
              onChange={(event) => updateAddress({ rack: event.target.value })}
            />
          </Field>
          <Field id="location-shelf" label="Prateleira">
            <Input
              id="location-shelf"
              name="shelf"
              placeholder="01"
              value={shelf}
              onChange={(event) => updateAddress({ shelf: event.target.value })}
            />
          </Field>
          <Field id="location-bin" label="Posição">
            <Input
              id="location-bin"
              name="bin"
              placeholder="opcional"
              value={bin}
              onChange={(event) => updateAddress({ bin: event.target.value })}
            />
          </Field>
        </div>
        <label className="flex min-h-11 items-center gap-3 rounded-lg border px-3 text-sm font-medium">
          <input name="isDefault" type="checkbox" className="size-4 accent-primary" />
          Local padrão do depósito
        </label>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button type="submit" disabled={submitting || !warehouses.length}>
            {submitting ? 'Salvando...' : 'Cadastrar'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
