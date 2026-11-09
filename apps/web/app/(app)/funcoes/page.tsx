'use client';

import { IconPencil, IconPlus, IconSearch, IconShield, IconTrash } from '@tabler/icons-react';
import { useCallback, useState } from 'react';

import { Button } from '@/components/ui/button';
import { ConfirmModal } from '@/components/ui/confirm-modal';
import { EmptyState, ErrorState, InlineAlert, LoadingState } from '@/components/ui/feedback';
import { Field, Input } from '@/components/ui/fields';
import { Modal } from '@/components/ui/modal';
import { Badge, Card, PageHeader } from '@/components/ui/page';
import { ApiError, apiFetch } from '@/lib/api';
import { permissionGroups } from '@/lib/job-functions';
import { jobFunctionResource, loadJobFunctions, type JobFunction } from '@/lib/screen-data';
import { useResource } from '@/lib/use-resource';
import { describeFailure } from '@/lib/failure';

type Draft = { mode: 'new' } | { mode: 'edit'; role: JobFunction };

export default function JobFunctionsPage(): React.ReactNode {
  const loader = useCallback(() => loadJobFunctions(), []);
  const { data, error, loading, reload } = useResource(loader, jobFunctionResource);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [removing, setRemoving] = useState<JobFunction | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function remove() {
    if (!removing) return;
    setSaving(true);
    setFailure(null);
    try {
      await apiFetch(`organization-roles/${encodeURIComponent(removing.id)}`, { method: 'DELETE' });
      setRemoving(null);
      await reload();
    } catch (caught) {
      setFailure(describeFailure(caught, 'Não foi possível excluir a função.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Funções"
        description="Cada empresa cria as funções do próprio time. O proprietário permanece protegido para ninguém perder o acesso."
        actions={
          <Button
            onClick={() => {
              setFailure(null);
              setDraft({ mode: 'new' });
            }}
          >
            <IconPlus className="size-4" />
            Nova função
          </Button>
        }
      />
      {loading ? <LoadingState label="Carregando funções..." /> : null}
      {error ? <ErrorState message={error} onRetry={reload} /> : null}
      {data && !data.length ? (
        <EmptyState
          title="Nenhuma função"
          message="Crie a primeira função desta empresa. As permissões são escolhidas aqui, não vêm prontas."
          action={
            <Button
              onClick={() => {
                setFailure(null);
                setDraft({ mode: 'new' });
              }}
            >
              Nova função
            </Button>
          }
        />
      ) : null}
      {data?.length ? (
        <div className="grid gap-3 lg:grid-cols-2">
          {data.map((role) => (
            <Card key={role.id} className="p-4 transition-colors hover:border-primary/30">
              <div className="flex items-start gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary">
                  <IconShield className="size-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="truncate font-semibold">{role.name}</p>
                    {role.protected ? <Badge tone="success">Protegida</Badge> : <Badge>Personalizada</Badge>}
                    {!role.active ? <Badge tone="warning">Inativa</Badge> : null}
                  </div>
                  <p className="mt-1 text-sm text-muted">
                    {role.permissions.length}{' '}
                    {role.permissions.length === 1 ? 'permissão' : 'permissões'}
                    {' · '}
                    {role.memberCount === 0
                      ? 'nenhum usuário'
                      : role.memberCount === 1
                        ? '1 usuário'
                        : `${role.memberCount} usuários`}
                  </p>
                </div>
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  className="min-h-9 px-3"
                  onClick={() => {
                    setFailure(null);
                    setDraft({ mode: 'edit', role });
                  }}
                >
                  <IconPencil className="size-4" />
                  Editar
                </Button>
                {role.protected ? null : (
                  <Button
                    variant="ghost"
                    className="min-h-9 px-3 text-danger"
                    onClick={() => {
                      setFailure(null);
                      setRemoving(role);
                    }}
                  >
                    <IconTrash className="size-4" />
                    Excluir
                  </Button>
                )}
              </div>
            </Card>
          ))}
        </div>
      ) : null}
      <FunctionModal
        key={draft === null ? 'closed' : draft.mode === 'new' ? 'new' : draft.role.id}
        draft={draft}
        saving={saving}
        failure={draft ? failure : null}
        onClose={() => {
          if (!saving) {
            setDraft(null);
            setFailure(null);
          }
        }}
        onSave={async (input) => {
          setSaving(true);
          setFailure(null);
          try {
            if (draft?.mode === 'edit') {
              await apiFetch(`organization-roles/${encodeURIComponent(draft.role.id)}`, {
                method: 'PATCH',
                body: JSON.stringify(
                  draft.role.protected ? { name: input.name } : input,
                ),
              });
            } else {
              await apiFetch('organization-roles', {
                method: 'POST',
                body: JSON.stringify({ name: input.name, permissions: input.permissions }),
              });
            }
            setDraft(null);
            await reload();
          } catch (caught) {
            setFailure(describeFailure(caught, 'Não foi possível salvar a função.'));
          } finally {
            setSaving(false);
          }
        }}
      />
      <ConfirmModal
        open={removing !== null}
        title="Excluir função"
        description={
          removing
            ? `“${removing.name}” deixa de aparecer na lista de papéis. Quem já usa essa função precisa ser mudado antes.`
            : undefined
        }
        confirmLabel="Excluir função"
        pendingLabel="Excluindo..."
        submitting={saving}
        error={removing ? failure : null}
        danger
        onClose={() => {
          if (!saving) {
            setRemoving(null);
            setFailure(null);
          }
        }}
        onConfirm={() => void remove()}
      />
    </div>
  );
}

function FunctionModal({
  draft,
  saving,
  failure,
  onClose,
  onSave,
}: {
  draft: Draft | null;
  saving: boolean;
  failure: string | null;
  onClose: () => void;
  onSave: (input: { name: string; permissions: string[]; active?: boolean }) => Promise<void>;
}): React.ReactNode {
  const role = draft?.mode === 'edit' ? draft.role : null;
  const [name, setName] = useState(role?.name ?? '');
  const [permissions, setPermissions] = useState<string[]>(role?.permissions ?? []);
  const [active, setActive] = useState(role?.active ?? true);
  const [query, setQuery] = useState('');
  const locked = role?.protected === true;
  const needle = query.trim().toLocaleLowerCase('pt-BR');
  const visibleGroups = permissionGroups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => {
        if (!needle) return true;
        return (
          item.label.toLocaleLowerCase('pt-BR').includes(needle) ||
          item.id.toLocaleLowerCase('pt-BR').includes(needle)
        );
      }),
    }))
    .filter((group) => group.items.length > 0);

  function toggle(id: string, checked: boolean) {
    setPermissions((current) =>
      checked ? [...new Set([...current, id])] : current.filter((item) => item !== id),
    );
  }

  function toggleGroup(ids: string[], checked: boolean) {
    setPermissions((current) => {
      const next = new Set(current);
      for (const id of ids) {
        if (checked) next.add(id);
        else next.delete(id);
      }
      return [...next];
    });
  }

  return (
    <Modal
      open={draft !== null}
      wide
      title={draft?.mode === 'edit' ? 'Editar função de acesso' : 'Criar nova função de acesso'}
      description={
        locked
          ? 'O proprietário mantém todas as permissões. Só o nome pode mudar.'
          : 'O nome e as permissões valem só para esta empresa.'
      }
      onClose={onClose}
      footer={
        <div className="flex w-full flex-col gap-3 sm:flex-row sm:items-center">
          <p className="text-sm text-muted sm:mr-auto">
            {permissions.length} {permissions.length === 1 ? 'permissão selecionada' : 'permissões selecionadas'}
          </p>
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <Button variant="secondary" onClick={onClose} disabled={saving}>
              Cancelar
            </Button>
            <Button type="submit" form="function-form" disabled={saving || name.trim().length < 2}>
              {saving ? 'Salvando...' : draft?.mode === 'edit' ? 'Salvar alterações' : 'Criar função'}
            </Button>
          </div>
        </div>
      }
    >
      <form
        key={role?.id ?? 'new'}
        id="function-form"
        className="grid gap-5"
        onSubmit={(event) => {
          event.preventDefault();
          const payload = {
            name: name.trim(),
            permissions,
            ...(role && !locked ? { active } : {}),
          };
          void onSave(payload);
        }}
      >
        {failure ? <InlineAlert tone="danger">{failure}</InlineAlert> : null}
        <Field id="function-name" label="Nome" required hint="Por exemplo: Operador de caixa, Vendedor, Financeiro.">
          <Input
            id="function-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={80}
            required
            autoFocus
          />
        </Field>
        <div className="relative">
          <IconSearch className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <Input
            id="function-permission-search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Buscar permissão, por exemplo Caixa ou NF-e"
            className="pl-9"
            aria-label="Buscar permissão"
          />
        </div>
        <div className="grid gap-4">
          {visibleGroups.length === 0 ? (
            <p className="text-sm text-muted">Nenhuma permissão com esse texto.</p>
          ) : null}
          {visibleGroups.map((group) => {
            const ids = group.items.map((item) => item.id);
            const selected = ids.filter((id) => permissions.includes(id)).length;
            const allSelected = selected === ids.length;
            return (
              <fieldset key={group.label} className="grid gap-3 rounded-xl border border-border bg-surface-subtle/40 p-3">
                <legend className="flex w-full items-center justify-between gap-3 px-1 text-sm font-semibold">
                  <span>
                    {group.label}
                    <span className="ml-2 text-xs font-medium text-muted">
                      {selected}/{ids.length}
                    </span>
                  </span>
                  {locked ? null : (
                    <button
                      type="button"
                      className="text-xs font-semibold text-primary"
                      onClick={() => toggleGroup(ids, !allSelected)}
                    >
                      {allSelected ? 'Desmarcar todos' : 'Marcar grupo'}
                    </button>
                  )}
                </legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  {group.items.map((item) => {
                    const checked = permissions.includes(item.id);
                    return (
                      <label
                        key={item.id}
                        className={`flex min-h-11 items-start gap-3 rounded-lg border px-3 py-2 text-sm transition-colors ${
                          checked ? 'border-primary/30 bg-primary-soft' : 'border-transparent hover:bg-surface'
                        }`}
                      >
                        <input
                          type="checkbox"
                          className="mt-0.5 size-4 accent-primary"
                          checked={checked}
                          disabled={locked}
                          onChange={(event) => toggle(item.id, event.target.checked)}
                        />
                        <span>{item.label}</span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            );
          })}
        </div>
        {role && !locked ? (
          <label className="flex min-h-11 items-center gap-3 rounded-xl border px-3 text-sm font-medium">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={active}
              disabled={role.memberCount > 0 && active}
              onChange={(event) => setActive(event.target.checked)}
            />
            Função disponível para novos usuários
          </label>
        ) : null}
        {role && !locked && role.memberCount > 0 && active ? (
          <p className="text-sm text-muted">
            Mude o papel de quem usa esta função antes de desativá-la.
          </p>
        ) : null}
      </form>
    </Modal>
  );
}
