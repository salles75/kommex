'use client';

import {
  IconDotsVertical,
  IconEye,
  IconEyeOff,
  IconLock,
  IconMail,
  IconPencil,
  IconPercentage,
  IconUser,
  IconUserOff,
  IconUserPlus,
} from '@tabler/icons-react';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { ConfirmModal } from '@/components/ui/confirm-modal';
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
import { describeFailure } from '@/lib/failure';
import { clearSessionCache, loadSession, peekSession } from '@/lib/session';

function isOwner(member: Member): boolean {
  return member.protected === true || member.role === 'OWNER';
}

function roleTitle(member: Member): string {
  return member.roleName || (member.role === 'OWNER' ? 'Proprietário' : 'Sem função');
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ''}${parts[parts.length - 1]![0] ?? ''}`.toUpperCase();
}

function commissionLabel(value: Member['commissionPercent']): string {
  if (value == null || value === '') return 'Sem comissão';
  const text = String(value);
  return `${text.replace('.', ',')}%`;
}

function strongPassword(): string {
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const digits = '23456789';
  const symbols = '!@#$%*-_';
  const all = lower + upper + digits + symbols;
  const pick = (set: string) => set[crypto.getRandomValues(new Uint8Array(1))[0]! % set.length]!;
  const chars = [pick(lower), pick(upper), pick(digits), pick(symbols)];
  for (const byte of crypto.getRandomValues(new Uint8Array(12))) chars.push(all[byte % all.length]!);
  const order = crypto.getRandomValues(new Uint8Array(chars.length));
  return chars
    .map((char, index) => ({ char, sort: order[index]! }))
    .sort((left, right) => left.sort - right.sort)
    .map((item) => item.char)
    .join('');
}

export default function UsersPage(): React.ReactNode {
  const loader = useCallback(() => loadUsers(), []);
  const functionsLoader = useCallback(() => loadJobFunctions(), []);
  const { data, error, loading, reload } = useResource(loader, userResource);
  const functions = useResource(functionsLoader, jobFunctionResource);
  const [editing, setEditing] = useState<Member | 'new' | null>(null);
  const [passwordFor, setPasswordFor] = useState<Member | null>(null);
  const [statusFor, setStatusFor] = useState<Member | null>(null);
  const [menuId, setMenuId] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const assignable = (functions.data ?? []).filter((item) => item.active && !item.protected);

  useEffect(() => {
    if (!menuId) return;
    function close(event: MouseEvent): void {
      if (menuRef.current?.contains(event.target as Node)) return;
      setMenuId(null);
    }
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [menuId]);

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
        const name = String(form.get('name') ?? '').trim();
        const email = String(form.get('email') ?? '').trim();
        await apiFetch(`users/${encodeURIComponent(editing.id)}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name,
            email,
            ...(owner ? {} : { roleId, commissionPercent }),
            ...(owner ? {} : { active: form.get('active') === 'on' }),
          }),
        });
        if (peekSession()?.userId === editing.id) {
          clearSessionCache();
          await loadSession({ fresh: true });
          window.dispatchEvent(new Event('kommex-session'));
        }
      }
      setEditing(null);
      await reload();
    } catch (caught) {
      setFailure(
        describeFailure(caught, 'Não foi possível salvar o usuário.',)
      );
    } finally {
      setSaving(false);
    }
  }

  async function changePassword(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!passwordFor) return;
    const password = String(new FormData(event.currentTarget).get('password') ?? '');
    if (password.length < 8) {
      setFailure('A senha precisa ter no mínimo 8 caracteres.');
      return;
    }
    setFailure(null);
    setSaving(true);
    try {
      await apiFetch(`users/${encodeURIComponent(passwordFor.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ password }),
      });
      setPasswordFor(null);
    } catch (caught) {
      setFailure(describeFailure(caught, 'Não foi possível alterar a senha.'));
    } finally {
      setSaving(false);
    }
  }

  async function setActive(member: Member, active: boolean) {
    setFailure(null);
    setSaving(true);
    try {
      await apiFetch(`users/${encodeURIComponent(member.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ active }),
      });
      setStatusFor(null);
      await reload();
    } catch (caught) {
      setFailure(describeFailure(caught, 'Não foi possível alterar o acesso.'));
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
              <Link href="/funcoes">Gerenciar funções</Link>
            </Button>
            <Button onClick={() => setEditing('new')} disabled={functions.data != null && !assignable.length}>
              <IconUserPlus className="size-4" />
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
              <IconUserPlus className="size-4" />
              Novo usuário
            </Button>
          }
        />
      ) : null}
      {data?.length ? (
        <Card className="overflow-hidden p-0">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="border-b bg-surface-subtle text-xs font-semibold uppercase tracking-wide text-muted">
                <tr>
                  <th className="px-4 py-3 font-semibold">Usuário</th>
                  <th className="px-4 py-3 font-semibold">Função</th>
                  <th className="px-4 py-3 font-semibold">Comissão</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 text-right font-semibold">Ações</th>
                </tr>
              </thead>
              <tbody>
                {data.map((member) => (
                  <tr key={member.id} className="border-b last:border-b-0">
                    <td className="px-4 py-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-primary-soft text-sm font-semibold text-primary">
                          {initials(member.name)}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate font-semibold">{member.name}</p>
                          <p className="truncate text-muted">{member.email}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={isOwner(member) ? 'success' : 'neutral'}>{roleTitle(member)}</Badge>
                    </td>
                    <td className="px-4 py-3">
                      {isOwner(member) ? (
                        <span className="text-muted">—</span>
                      ) : (
                        <Badge>{commissionLabel(member.commissionPercent)}</Badge>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={member.active ? 'success' : 'neutral'}>
                        {member.active ? 'Ativo' : 'Inativo'}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div
                        className="relative inline-flex"
                        ref={menuId === member.id ? menuRef : undefined}
                      >
                        <Button
                          variant="ghost"
                          className="size-9 min-h-9 px-0"
                          aria-label={`Ações de ${member.name}`}
                          aria-expanded={menuId === member.id}
                          onClick={() => setMenuId((current) => (current === member.id ? null : member.id))}
                        >
                          <IconDotsVertical className="size-4" />
                        </Button>
                        {menuId === member.id ? (
                          <div className="absolute right-0 z-20 mt-1 w-48 rounded-xl border border-border bg-surface p-1 text-left shadow-card">
                            <MenuButton
                              icon={IconPencil}
                              label="Editar"
                              onClick={() => {
                                setFailure(null);
                                setMenuId(null);
                                setEditing(member);
                              }}
                            />
                            <MenuButton
                              icon={IconLock}
                              label="Alterar senha"
                              onClick={() => {
                                setFailure(null);
                                setMenuId(null);
                                setPasswordFor(member);
                              }}
                            />
                            {isOwner(member) ? null : (
                              <MenuButton
                                icon={IconUserOff}
                                label={member.active ? 'Desativar' : 'Reativar'}
                                danger={member.active}
                                onClick={() => {
                                  setFailure(null);
                                  setMenuId(null);
                                  setStatusFor(member);
                                }}
                              />
                            )}
                          </div>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : null}
      <Modal
        open={editing !== null}
        title={
          editing === 'new' ? (
            <span className="inline-flex items-center gap-2">
              <IconUserPlus className="size-5 text-primary" aria-hidden="true" />
              Adicionar novo usuário
            </span>
          ) : (
            'Editar acesso'
          )
        }
        description={
          editing === 'new'
            ? 'Defina nome, e-mail, senha e uma função já cadastrada. A senha não fica visível depois de salvar.'
            : 'Altere nome e e-mail. A senha fica em Alterar senha. A função do proprietário permanece.'
        }
        onClose={() => {
          if (saving) return;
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
          className="grid gap-6"
          onSubmit={(event) => void save(event)}
        >
          {failure && editing ? (
            <InlineAlert tone="danger">{failure}</InlineAlert>
          ) : null}
          {editing === 'new' ? (
            <section className="grid gap-4">
              <h3 className="text-sm font-semibold">Credenciais de acesso</h3>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="user-name" label="Nome completo" required>
                  <IconInput icon={IconUser}>
                    <Input id="user-name" name="name" required autoFocus className="pl-10" />
                  </IconInput>
                </Field>
                <Field id="user-email" label="E-mail" required>
                  <IconInput icon={IconMail}>
                    <Input id="user-email" name="email" type="email" required autoComplete="off" className="pl-10" />
                  </IconInput>
                </Field>
                <div className="sm:col-span-2">
                  <PasswordField id="user-password" label="Senha inicial" />
                </div>
              </div>
            </section>
          ) : editing ? (
            <section className="grid gap-4">
              <h3 className="text-sm font-semibold">Dados de acesso</h3>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="user-name" label="Nome completo" required>
                  <IconInput icon={IconUser}>
                    <Input
                      id="user-name"
                      name="name"
                      required
                      autoFocus
                      autoComplete="off"
                      defaultValue={editing.name}
                      className="pl-10"
                    />
                  </IconInput>
                </Field>
                <Field id="user-email" label="E-mail" required>
                  <IconInput icon={IconMail}>
                    <Input
                      id="user-email"
                      name="email"
                      type="email"
                      required
                      autoComplete="off"
                      defaultValue={editing.email}
                      className="pl-10"
                    />
                  </IconInput>
                </Field>
              </div>
            </section>
          ) : null}
          <section className="grid gap-4">
            <h3 className="text-sm font-semibold">
              {editing && editing !== 'new' && isOwner(editing) ? 'Função' : 'Função e comissão'}
            </h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <RoleField
                editing={editing}
                assignable={assignable}
                functionsReady={functions.data != null}
              />
              {editing && editing !== 'new' && isOwner(editing) ? null : (
                <Field
                  id="user-commission"
                  label="Comissão (%)"
                  hint="Percentual sobre as vendas confirmadas desta pessoa no dia. Relatórios usa este número. Em branco, não há comissão."
                >
                  <IconInput icon={IconPercentage}>
                    <Input
                      id="user-commission"
                      name="commissionPercent"
                      type="number"
                      min="0"
                      max="100"
                      step="0.01"
                      placeholder="0.00"
                      className="pl-10"
                      defaultValue={editing && editing !== 'new' ? (editing.commissionPercent ?? '') : ''}
                    />
                  </IconInput>
                </Field>
              )}
              {editing && editing !== 'new' ? (
                <label className="flex min-h-11 items-center gap-3 rounded-xl border border-border px-3 text-sm font-medium sm:col-span-2">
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
            </div>
          </section>
        </form>
      </Modal>
      <Modal
        open={passwordFor !== null}
        title={
          <span className="inline-flex items-center gap-2">
            <IconLock className="size-5 text-primary" aria-hidden="true" />
            Alterar senha
          </span>
        }
        description={passwordFor ? `Nova senha de ${passwordFor.name}. A senha anterior deixa de valer.` : undefined}
        onClose={() => {
          if (saving) return;
          setPasswordFor(null);
          setFailure(null);
        }}
        footer={
          <>
            <Button variant="secondary" onClick={() => setPasswordFor(null)} disabled={saving}>
              Cancelar
            </Button>
            <Button type="submit" form="password-form" disabled={saving}>
              {saving ? 'Salvando...' : 'Alterar senha'}
            </Button>
          </>
        }
      >
        <form
          id="password-form"
          key={passwordFor?.id ?? 'closed'}
          className="grid gap-4"
          onSubmit={(event) => void changePassword(event)}
        >
          {failure && passwordFor ? <InlineAlert tone="danger">{failure}</InlineAlert> : null}
          <PasswordField id="user-new-password" label="Nova senha" />
        </form>
      </Modal>
      <ConfirmModal
        open={statusFor !== null}
        title={statusFor?.active ? 'Desativar usuário' : 'Reativar usuário'}
        description={
          statusFor?.active
            ? `${statusFor.name} deixa de entrar nesta empresa. A conta não é apagada.`
            : `${statusFor?.name ?? 'Esta pessoa'} volta a entrar com a senha atual.`
        }
        confirmLabel={statusFor?.active ? 'Desativar' : 'Reativar'}
        pendingLabel="Salvando..."
        submitting={saving}
        error={failure}
        danger={statusFor?.active === true}
        onClose={() => {
          if (saving) return;
          setStatusFor(null);
          setFailure(null);
        }}
        onConfirm={() => {
          if (statusFor) void setActive(statusFor, !statusFor.active);
        }}
      />
    </div>
  );
}

function MenuButton({
  icon: Icon,
  label,
  danger = false,
  onClick,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  danger?: boolean;
  onClick: () => void;
}): React.ReactNode {
  return (
    <button
      type="button"
      className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium hover:bg-surface-subtle ${danger ? 'text-danger' : ''}`}
      onClick={onClick}
    >
      <Icon className="size-4" />
      {label}
    </button>
  );
}

function IconInput({
  icon: Icon,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>;
  children: React.ReactNode;
}): React.ReactNode {
  return (
    <div className="relative">
      <Icon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
      {children}
    </div>
  );
}

function PasswordField({ id, label }: { id: string; label: string }): React.ReactNode {
  const [value, setValue] = useState('');
  const [visible, setVisible] = useState(false);
  return (
    <Field id={id} label={label} required hint="Mínimo de 8 caracteres.">
      <div className="relative">
        <IconLock className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
        <Input
          id={id}
          name="password"
          type={visible ? 'text' : 'password'}
          autoComplete="new-password"
          minLength={8}
          required
          value={value}
          onChange={(event) => setValue(event.target.value)}
          className="pr-11 pl-10"
        />
        <button
          type="button"
          className="absolute top-1/2 right-2 grid size-8 -translate-y-1/2 place-items-center rounded-lg text-muted hover:bg-surface-subtle hover:text-foreground"
          aria-label={visible ? 'Ocultar senha' : 'Mostrar senha'}
          onClick={() => setVisible((current) => !current)}
        >
          {visible ? <IconEyeOff className="size-4" /> : <IconEye className="size-4" />}
        </button>
      </div>
      <button
        type="button"
        className="mt-2 text-xs font-semibold text-primary"
        onClick={() => {
          setValue(strongPassword());
          setVisible(true);
        }}
      >
        Gerar senha forte
      </button>
    </Field>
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
    <Field id="user-role" label="Função" required>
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
