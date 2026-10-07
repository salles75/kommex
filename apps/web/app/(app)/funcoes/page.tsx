'use client';

import { IconPencil, IconPlus, IconShield, IconTrash } from '@tabler/icons-react';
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
      setFailure(caught instanceof ApiError ? caught.message : 'Não foi possível excluir a função.');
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
        <Card>
          <div className="divide-y">
            {data.map((role) => (
              <article
                key={role.id}
                className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-6"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary">
                    <IconShield className="size-5" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{role.name}</p>
                    <p className="text-sm text-muted">
                      {role.permissions.length}{' '}
                      {role.permissions.length === 1 ? 'permissão' : 'permissões'}
                      {' · '}
                      {role.memberCount === 0
                        ? 'ninguém usa'
                        : role.memberCount === 1
                          ? '1 pessoa'
                          : `${role.memberCount} pessoas`}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {role.protected ? <Badge tone="success">Protegida</Badge> : null}
                  {!role.active ? <Badge tone="neutral">Inativa</Badge> : null}
                  <Button
                    variant="ghost"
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
                      className="min-h-9 px-3"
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
              </article>
            ))}
          </div>
        </Card>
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
            setFailure(caught instanceof ApiError ? caught.message : 'Não foi possível salvar a função.');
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
  const locked = role?.protected === true;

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
      title={draft?.mode === 'edit' ? 'Editar função' : 'Nova função'}
      description={
        locked
          ? 'O proprietário mantém todas as permissões. Só o nome pode mudar.'
          : 'O nome e as permissões valem só para esta empresa.'
      }
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button type="submit" form="function-form" disabled={saving || name.trim().length < 2}>
            {saving ? 'Salvando...' : draft?.mode === 'edit' ? 'Salvar alterações' : 'Criar função'}
          </Button>
        </>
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
        <div className="grid gap-4">
          {permissionGroups.map((group) => {
            const ids = group.items.map((item) => item.id);
            const selected = ids.filter((id) => permissions.includes(id)).length;
            return (
              <fieldset key={group.label} className="grid gap-2 rounded-xl border p-3">
                <legend className="flex w-full items-center justify-between gap-3 px-1 text-sm font-semibold">
                  <span>{group.label}</span>
                  {locked ? null : (
                    <button
                      type="button"
                      className="text-xs font-semibold text-primary"
                      onClick={() => toggleGroup(ids, selected !== ids.length)}
                    >
                      {selected === ids.length ? 'Limpar' : 'Marcar grupo'}
                    </button>
                  )}
                </legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  {group.items.map((item) => (
                    <label
                      key={item.id}
                      className="flex min-h-11 items-start gap-3 rounded-lg px-2 py-2 text-sm"
                    >
                      <input
                        type="checkbox"
                        className="mt-0.5 size-4 accent-primary"
                        checked={permissions.includes(item.id)}
                        disabled={locked}
                        onChange={(event) => toggle(item.id, event.target.checked)}
                      />
                      <span>{item.label}</span>
                    </label>
                  ))}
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
