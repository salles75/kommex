'use client';

import { IconBuildingWarehouse, IconPencil, IconPlus } from '@tabler/icons-react';
import { useCallback, useState } from 'react';

import { InventoryNav } from '@/components/layout/inventory-nav';
import { ZipLookup } from '@/components/forms/registry-lookup';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, InlineAlert, LoadingState } from '@/components/ui/feedback';
import { Field, Input, Select, Textarea } from '@/components/ui/fields';
import { Modal } from '@/components/ui/modal';
import { Badge, Card, PageHeader } from '@/components/ui/page';
import { usePermission } from '@/lib/access';
import { apiFetch, normalizeWarehouses } from '@/lib/api';
import type { WarehouseView } from '@/lib/types';
import { useResource } from '@/lib/use-resource';
import { describeFailure } from '@/lib/failure';

interface Branch {
  id: string;
  name: string;
}

interface OrganizationResource {
  branches: Branch[];
}

function clean(value: FormDataEntryValue | null): string | null {
  const text = String(value ?? '').trim();
  return text || null;
}

function digits(value: FormDataEntryValue | null): string | null {
  const text = String(value ?? '').replace(/\D/g, '');
  return text || null;
}

function warehouseProfile(form: FormData) {
  return {
    code: clean(form.get('code')),
    description: clean(form.get('description')),
    zipCode: digits(form.get('zipCode')),
    street: clean(form.get('street')),
    number: clean(form.get('number')),
    complement: clean(form.get('complement')),
    district: clean(form.get('district')),
    city: clean(form.get('city')),
    state: clean(form.get('state'))?.toUpperCase() ?? null,
    contactName: clean(form.get('contactName')),
    phone: digits(form.get('phone')),
    notes: clean(form.get('notes')),
  };
}

function placeLine(warehouse: WarehouseView): string | null {
  const street = [warehouse.street, warehouse.number].filter(Boolean).join(', ');
  const locality = [warehouse.city, warehouse.state].filter(Boolean).join('/');
  const region = [warehouse.district, locality].filter(Boolean).join(' · ');
  return [street, region].filter(Boolean).join(' · ') || null;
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
    const profile = warehouseProfile(form);
    if (profile.zipCode && profile.zipCode.length !== 8) {
      setFailure('O CEP precisa ter 8 dígitos.');
      setSaving(false);
      return;
    }
    if (profile.state && !/^[A-Z]{2}$/.test(profile.state)) {
      setFailure('A UF precisa ter 2 letras.');
      setSaving(false);
      return;
    }
    if (profile.phone && profile.phone.length < 8) {
      setFailure('O telefone precisa ter pelo menos 8 dígitos.');
      setSaving(false);
      return;
    }
    try {
      if (editing === 'new') {
        await apiFetch('inventory/warehouses', {
          method: 'POST',
          body: JSON.stringify({
            branchId: String(form.get('branchId') ?? ''),
            name: String(form.get('name') ?? '').trim(),
            ...profile,
          }),
        });
      } else if (editing) {
        await apiFetch(`inventory/warehouses/${encodeURIComponent(editing.id)}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: String(form.get('name') ?? '').trim(),
            active: form.get('active') === 'on',
            ...profile,
          }),
        });
      }
      setEditing(null);
      await reload();
    } catch (caught) {
      setFailure(describeFailure(caught, 'Não foi possível salvar o depósito.'));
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
                  <div className="min-w-0">
                    <p className="font-semibold">
                      {warehouse.name}
                      {warehouse.code ? <span className="ml-2 text-sm font-medium text-muted">{warehouse.code}</span> : null}
                    </p>
                    <p className="text-sm text-muted">{warehouse.branchName}</p>
                    {warehouse.description ? <p className="mt-1 text-sm">{warehouse.description}</p> : null}
                    {placeLine(warehouse) ? <p className="mt-1 text-sm text-muted">{placeLine(warehouse)}</p> : null}
                    {warehouse.contactName || warehouse.phone ? (
                      <p className="mt-1 text-sm text-muted">
                        {[warehouse.contactName, warehouse.phone].filter(Boolean).join(' · ')}
                      </p>
                    ) : null}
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
        description="Nome, código e o endereço em que o estoque fica. Esses dados aparecem para a equipe identificar o depósito."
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
        <form
          id="warehouse-form"
          key={editing && editing !== 'new' ? editing.id : 'new'}
          className="grid gap-5 sm:grid-cols-2"
          onSubmit={(event) => void save(event)}
        >
          {failure ? <div className="sm:col-span-2"><InlineAlert tone="danger">{failure}</InlineAlert></div> : null}
          <h3 className="text-sm font-semibold sm:col-span-2">Identificação</h3>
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
          <Field id="warehouse-name" label="Nome" required hint="Como a equipe chama este depósito.">
            <Input
              id="warehouse-name"
              name="name"
              required
              autoFocus
              maxLength={160}
              placeholder="Ex.: Loja, Centro de distribuição"
              defaultValue={editing && editing !== 'new' ? editing.name : ''}
            />
          </Field>
          <Field id="warehouse-code" label="Código" hint="Opcional. Um código curto da operação.">
            <Input
              id="warehouse-code"
              name="code"
              maxLength={40}
              defaultValue={editing && editing !== 'new' ? editing.code ?? '' : ''}
            />
          </Field>
          <div className="sm:col-span-2">
            <Field id="warehouse-description" label="O que é este depósito" hint="Para distinguir loja, galpão, reserva ou outro uso.">
              <Textarea
                id="warehouse-description"
                name="description"
                maxLength={500}
                defaultValue={editing && editing !== 'new' ? editing.description ?? '' : ''}
              />
            </Field>
          </div>
          <div className="sm:col-span-2">
            <h3 className="text-sm font-semibold">Onde fica</h3>
          </div>
          <Field id="warehouse-zip" label="CEP" hint="Com os 8 dígitos, o endereço é preenchido.">
            <ZipLookup
              id="warehouse-zip"
              defaultValue={editing && editing !== 'new' ? editing.zipCode ?? '' : ''}
            />
          </Field>
          <Field id="warehouse-street" label="Logradouro">
            <Input id="warehouse-street" name="street" maxLength={160} defaultValue={editing && editing !== 'new' ? editing.street ?? '' : ''} />
          </Field>
          <Field id="warehouse-number" label="Número">
            <Input id="warehouse-number" name="number" maxLength={20} defaultValue={editing && editing !== 'new' ? editing.number ?? '' : ''} />
          </Field>
          <Field id="warehouse-complement" label="Complemento">
            <Input id="warehouse-complement" name="complement" maxLength={80} defaultValue={editing && editing !== 'new' ? editing.complement ?? '' : ''} />
          </Field>
          <Field id="warehouse-district" label="Bairro">
            <Input id="warehouse-district" name="district" maxLength={80} defaultValue={editing && editing !== 'new' ? editing.district ?? '' : ''} />
          </Field>
          <Field id="warehouse-city" label="Cidade">
            <Input id="warehouse-city" name="city" maxLength={80} defaultValue={editing && editing !== 'new' ? editing.city ?? '' : ''} />
          </Field>
          <Field id="warehouse-state" label="UF">
            <Input id="warehouse-state" name="state" maxLength={2} defaultValue={editing && editing !== 'new' ? editing.state ?? '' : ''} />
          </Field>
          <div className="sm:col-span-2">
            <h3 className="text-sm font-semibold">Contato no local</h3>
          </div>
          <Field id="warehouse-contact" label="Responsável">
            <Input id="warehouse-contact" name="contactName" maxLength={120} defaultValue={editing && editing !== 'new' ? editing.contactName ?? '' : ''} />
          </Field>
          <Field id="warehouse-phone" label="Telefone">
            <Input id="warehouse-phone" name="phone" inputMode="tel" maxLength={20} defaultValue={editing && editing !== 'new' ? editing.phone ?? '' : ''} />
          </Field>
          <div className="sm:col-span-2">
            <Field id="warehouse-notes" label="Observações" hint="Referência de acesso, horário ou outro detalhe da operação.">
              <Textarea id="warehouse-notes" name="notes" maxLength={2000} defaultValue={editing && editing !== 'new' ? editing.notes ?? '' : ''} />
            </Field>
          </div>
          {editing && editing !== 'new' ? (
            <label className="flex min-h-11 items-center gap-3 rounded-xl border px-3 text-sm font-medium sm:col-span-2">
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
