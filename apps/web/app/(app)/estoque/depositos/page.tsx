'use client';

import { IconBuildingWarehouse, IconPencil, IconPlus } from '@tabler/icons-react';
import { useCallback, useState } from 'react';

import { InventoryNav } from '@/components/layout/inventory-nav';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, InlineAlert, LoadingState } from '@/components/ui/feedback';
import { Field, Input, Select } from '@/components/ui/fields';
import { Modal } from '@/components/ui/modal';
import { Badge, Card, PageHeader } from '@/components/ui/page';
import { usePermission } from '@/lib/access';
import { apiFetch, normalizeWarehouses } from '@/lib/api';
import type { WarehouseView } from '@/lib/types';
import { useResource } from '@/lib/use-resource';

interface Branch {
  id: string;
  name: string;
}

interface OrganizationResource {
  branches: Branch[];
}

export default function WarehousesPage(): React.ReactNode {
  const warehouseWrite = usePermission('organization.write');
  const loader = useCallback(async () => {
    const [warehousesPayload, organization] = await Promise.all([
      apiFetch('inventory/warehouses'),
      apiFetch<OrganizationResource>('organization'),
    ]);
    return {
      warehouses: normalizeWarehouses(warehousesPayload),
      branches: organization.branches,
    };
  }, []);
  const { data, error, loading, reload } = useResource(loader, { key: 'screen:depositos', tags: ['inventory', 'organization'] });
  const [editing, setEditing] = useState<WarehouseView | 'new' | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setFailure(null);
    setSaving(true);
    try {
      if (editing === 'new') {
        await apiFetch('inventory/warehouses', {
          method: 'POST',
          body: JSON.stringify({
            branchId: String(form.get('branchId') ?? ''),
            name: String(form.get('name') ?? '').trim(),
          }),
        });
      } else if (editing) {
        await apiFetch(`inventory/warehouses/${encodeURIComponent(editing.id)}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: String(form.get('name') ?? '').trim(),
            active: form.get('active') === 'on',
          }),
        });
      }
      setEditing(null);
      await reload();
    } catch (caught) {
      setFailure(caught instanceof Error ? caught.message : 'Não foi possível salvar o depósito.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Depósitos"
        description="Organize onde o estoque fica. Um depósito com saldo, reserva, caixa aberto ou operação pendente não pode ser desativado."
        actions={
          warehouseWrite.allowed ? (
          <Button onClick={() => setEditing('new')} disabled={!data?.branches.length}>
            <IconPlus className="size-4" />
            Novo depósito
          </Button>
          ) : null
        }
      />
      <InventoryNav />
      {loading ? <LoadingState label="Carregando depósitos..." /> : null}
      {error ? <ErrorState message={error} onRetry={reload} /> : null}
      {data && !data.warehouses.length ? (
        <EmptyState
          title="Nenhum depósito"
          message="Cadastre o primeiro depósito da filial."
          action={
            warehouseWrite.allowed ? (
              <Button onClick={() => setEditing('new')}>Novo depósito</Button>
            ) : undefined
          }
        />
      ) : null}
      {data?.warehouses.length ? (
        <Card>
          <div className="divide-y">
            {data.warehouses.map((warehouse) => (
              <article
                key={warehouse.id}
                className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-6"
              >
                <div className="flex items-center gap-3">
                  <span className="grid size-10 place-items-center rounded-xl bg-primary-soft text-primary">
                    <IconBuildingWarehouse className="size-5" />
                  </span>
                  <div>
                    <p className="font-semibold">{warehouse.name}</p>
                    <p className="text-sm text-muted">{warehouse.branchName}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone={warehouse.active ? 'success' : 'neutral'}>
                    {warehouse.active ? 'Ativo' : 'Inativo'}
                  </Badge>
                  {warehouseWrite.allowed ? (
                  <Button variant="ghost" className="min-h-9 px-3" onClick={() => setEditing(warehouse)}>
                    <IconPencil className="size-4" />
                    Editar
                  </Button>
                  ) : null}
                </div>
              </article>
            ))}
          </div>
        </Card>
      ) : null}
      <Modal
        open={editing !== null}
        title={editing === 'new' ? 'Novo depósito' : 'Editar depósito'}
        description="O nome aparece em pedidos, compras, caixa, estoque e transferências."
        onClose={() => {
          setEditing(null);
          setFailure(null);
        }}
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditing(null)} disabled={saving}>
              Cancelar
            </Button>
            <Button type="submit" form="warehouse-form" disabled={saving}>
              {saving ? 'Salvando...' : 'Salvar depósito'}
            </Button>
          </>
        }
      >
        <form id="warehouse-form" className="space-y-5" onSubmit={(event) => void save(event)}>
          {failure ? <InlineAlert tone="danger">{failure}</InlineAlert> : null}
          {editing === 'new' ? (
            <Field id="warehouse-branch" label="Filial" required>
              <Select id="warehouse-branch" name="branchId" required defaultValue={data?.branches[0]?.id}>
                {(data?.branches ?? []).map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
          <Field id="warehouse-name" label="Nome" required>
            <Input
              id="warehouse-name"
              name="name"
              required
              autoFocus
              placeholder="Ex.: Loja, Centro de distribuição"
              defaultValue={editing && editing !== 'new' ? editing.name : ''}
            />
          </Field>
          {editing && editing !== 'new' ? (
            <label className="flex min-h-11 items-center gap-3 rounded-xl border px-3 text-sm font-medium">
              <input
                name="active"
                type="checkbox"
                defaultChecked={editing.active}
                className="size-4 accent-primary"
              />
              Depósito ativo
            </label>
          ) : null}
        </form>
      </Modal>
    </div>
  );
}
