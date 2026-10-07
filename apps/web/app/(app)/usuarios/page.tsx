'use client';

import { IconPencil, IconPlus, IconUsers } from '@tabler/icons-react';
import Link from 'next/link';
import { useCallback, useState } from 'react';

import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, InlineAlert, LoadingState } from '@/components/ui/feedback';
import { Field, Input, Select } from '@/components/ui/fields';
import { Modal } from '@/components/ui/modal';
import { Badge, Card, PageHeader } from '@/components/ui/page';
import { ApiError, apiFetch } from '@/lib/api';
import { parseLocalizedDecimal } from '@/lib/form-utils';
import {
  jobFunctionResource,
  loadJobFunctions,
  loadUsers,
  userResource,
  type JobFunction,
  type Member,
} from '@/lib/screen-data';
import { useResource } from '@/lib/use-resource';

function isOwner(member: Member): boolean {
  return member.protected === true || member.role === 'OWNER';
}

function roleTitle(member: Member): string {
  return member.roleName || (member.role === 'OWNER' ? 'Proprietário' : 'Sem função');
}

export default function UsersPage(): React.ReactNode {
  const loader = useCallback(() => loadUsers(), []);
  const functionsLoader = useCallback(() => loadJobFunctions(), []);
  const { data, error, loading, reload } = useResource(loader, userResource);
  const functions = useResource(functionsLoader, jobFunctionResource);
  const [editing, setEditing] = useState<Member | 'new' | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const assignable = (functions.data ?? []).filter((item) => item.active && !item.protected);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const owner = editing !== 'new' && editing ? isOwner(editing) : false;
    const commissionText = String(form.get('commissionPercent') ?? '').trim();
    const commissionPercent = commissionText ? parseLocalizedDecimal(commissionText) : null;
    if (!owner && commissionText && commissionPercent == null) {
      setFailure('Informe uma comissão percentual válida.');
      return;
    }
    const roleId = String(form.get('roleId') ?? '');
    if (!owner && !roleId) {
      setFailure('Crie uma função antes de definir o papel desta pessoa.');
      return;
    }
    setFailure(null);
    setSaving(true);
    try {
      if (editing === 'new') {
        await apiFetch('users', {
          method: 'POST',
          body: JSON.stringify({
            name: String(form.get('name') ?? '').trim(),
            email: String(form.get('email') ?? '').trim(),
            password: String(form.get('password') ?? ''),
            roleId,
            commissionPercent,
          }),
        });
      } else if (editing) {
        await apiFetch(`users/${encodeURIComponent(editing.id)}`, {
          method: 'PATCH',
          body: JSON.stringify({
            ...(owner ? {} : { roleId, commissionPercent }),
            ...(owner ? {} : { active: form.get('active') === 'on' }),
          }),
        });
      }
      setEditing(null);
      await reload();
    } catch (caught) {
      setFailure(
        caught instanceof ApiError ? caught.message : 'Não foi possível salvar o usuário.',
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Usuários"
        description="Cada pessoa recebe uma função criada por esta empresa. A comissão entra nos relatórios de venda."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" asChild>
              <Link href="/funcoes">Funções</Link>
            </Button>
            <Button onClick={() => setEditing('new')} disabled={functions.data != null && !assignable.length}>
              <IconPlus className="size-4" />
              Novo usuário
            </Button>
          </div>
        }
      />
      {functions.data && !assignable.length ? (
        <p className="rounded-lg bg-warning-soft px-3 py-2.5 text-sm text-warning">
          Ainda não há uma função disponível para novos usuários.{' '}
          <Link href="/funcoes" className="font-semibold underline">
            Crie uma função
          </Link>{' '}
          antes de cadastrar o time.
        </p>
      ) : null}
      {loading ? <LoadingState label="Carregando usuários..." /> : null}
      {error ? <ErrorState message={error} onRetry={reload} /> : null}
      {data && !data.length ? (
        <EmptyState
          title="Nenhum usuário"
          message="Cadastre a primeira pessoa que trabalhará nesta organização."
          action={
            <Button onClick={() => setEditing('new')} disabled={!assignable.length}>
              Novo usuário
            </Button>
          }
        />
      ) : null}
      {data?.length ? (
        <Card>
          <div className="divide-y">
            {data.map((member) => (
              <article
                key={member.id}
                className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-6"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary">
                    <IconUsers className="size-5" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{member.name}</p>
                    <p className="truncate text-sm text-muted">{member.email}</p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={member.active ? 'success' : 'neutral'}>
                    {member.active ? 'Ativo' : 'Inativo'}
                  </Badge>
                  <span className="text-sm text-muted">{roleTitle(member)}</span>
                  {!isOwner(member) && member.commissionPercent != null ? (
                    <span className="text-sm">{member.commissionPercent}%</span>
                  ) : null}
                  <Button
                    variant="ghost"
                    className="min-h-9 px-3"
                    onClick={() => setEditing(member)}
                  >
                    <IconPencil className="size-4" />
                    Editar
                  </Button>
                </div>
              </article>
            ))}
          </div>
        </Card>
      ) : null}
      <Modal
        open={editing !== null}
        title={editing === 'new' ? 'Novo usuário' : 'Editar acesso'}
        description="O papel vem das funções desta empresa."
        onClose={() => {
          setEditing(null);
          setFailure(null);
        }}
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditing(null)} disabled={saving}>
              Cancelar
            </Button>
            <Button type="submit" form="user-form" disabled={saving || (editing === 'new' && !assignable.length)}>
              {saving ? 'Salvando...' : editing === 'new' ? 'Criar usuário' : 'Salvar alterações'}
            </Button>
          </>
        }
      >
        <form
          id="user-form"
          key={editing === 'new' ? 'new' : editing?.id ?? 'closed'}
          className="grid gap-5 sm:grid-cols-2"
          onSubmit={(event) => void save(event)}
        >
          {failure ? (
            <div className="sm:col-span-2">
              <InlineAlert tone="danger">{failure}</InlineAlert>
            </div>
          ) : null}
          {editing === 'new' ? (
            <>
              <Field id="user-name" label="Nome" required>
                <Input id="user-name" name="name" required autoFocus />
              </Field>
              <Field id="user-email" label="E-mail" required>
                <Input id="user-email" name="email" type="email" required />
              </Field>
              <div className="sm:col-span-2">
                <Field
                  id="user-password"
                  label="Senha inicial"
                  required
                  hint="Use pelo menos 12 caracteres."
                >
                  <Input
                    id="user-password"
                    name="password"
                    type="password"
                    minLength={12}
                    required
                  />
                </Field>
              </div>
            </>
          ) : null}
          <RoleField
            editing={editing}
            assignable={assignable}
            functionsReady={functions.data != null}
          />
          {editing && editing !== 'new' && isOwner(editing) ? null : (
            <Field id="user-commission" label="Comissão (%)" hint="Vazio significa sem comissão.">
              <Input
                id="user-commission"
                name="commissionPercent"
                type="number"
                min="0"
                max="100"
                step="0.01"
                defaultValue={editing && editing !== 'new' ? (editing.commissionPercent ?? '') : ''}
              />
            </Field>
          )}
          {editing && editing !== 'new' ? (
            <label className="flex min-h-11 items-center gap-3 rounded-xl border px-3 text-sm font-medium sm:col-span-2">
              <input
                name="active"
                type="checkbox"
                defaultChecked={editing.active}
                disabled={isOwner(editing)}
                className="size-4 accent-primary"
              />
              Pode acessar o sistema
            </label>
          ) : null}
        </form>
      </Modal>
    </div>
  );
}

function RoleField({
  editing,
  assignable,
  functionsReady,
}: {
  editing: Member | 'new' | null;
  assignable: JobFunction[];
  functionsReady: boolean;
}): React.ReactNode {
  const owner = editing && editing !== 'new' ? isOwner(editing) : false;
  const current =
    editing && editing !== 'new' && editing.roleId
      ? { id: editing.roleId, name: roleTitle(editing) }
      : null;
  const options =
    current && !assignable.some((item) => item.id === current.id)
      ? [{ id: current.id, name: current.name }, ...assignable]
      : assignable;

  return (
    <Field id="user-role" label="Papel" required>
      {owner && current ? (
        <Select id="user-role" name="roleId" defaultValue={current.id} disabled>
          <option value={current.id}>{current.name}</option>
        </Select>
      ) : options.length ? (
        <Select id="user-role" name="roleId" defaultValue={current?.id ?? options[0]?.id} required>
          {options.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </Select>
      ) : (
        <p className="text-sm text-muted">
          {functionsReady ? (
            <>
              Nenhuma função disponível.{' '}
              <Link href="/funcoes" className="font-semibold text-primary underline">
                Criar função
              </Link>
            </>
          ) : (
            'Carregando funções...'
          )}
        </p>
      )}
    </Field>
  );
}
