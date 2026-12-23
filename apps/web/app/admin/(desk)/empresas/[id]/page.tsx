import { IconArrowLeft } from '@tabler/icons-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import { createAccountAction, deleteAccountAction, updateAccountAction, updateOrganizationAction } from '@/app/admin/actions';
import { resetOwnerPasswordAction, setCompanyActiveAction, setCompanyPlanAction } from '@/app/admin/platform-actions';
import { ConfirmSubmit, SubmitButton } from '@/app/admin/ui';
import { Field, Input, Select } from '@/components/ui/fields';
import { companyPlan } from '@/lib/platform/companies';
import { STORE_FUNCTIONS, isUuid } from '@/lib/platform/functions';
import { listAccounts, tenantOwner, tenantProfile, type AccountRow } from '@/lib/platform/panel';
import { PLAN_NAMES, PLAN_TIERS } from '@/lib/plans/pricing';

import { Card, PlanBadge, StatusBadge } from '../../parts';

function roleLabel(role: string, roleName: string | null): string {
  if (role === 'OWNER') return 'Proprietário';
  return roleName ?? role;
}

export default async function CompanyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const profile = await tenantProfile(id);
  if (!profile) notFound();
  const [owner, accounts, plan] = await Promise.all([tenantOwner(id), listAccounts(id), companyPlan(id)]);
  const owners = accounts.filter((account) => account.role === 'OWNER');
  const staff = accounts.filter((account) => account.role !== 'OWNER');

  return (
    <>
      <Link
        href="/admin/empresas"
        className="mb-5 inline-flex items-center gap-1.5 text-sm font-medium text-muted hover:text-primary"
      >
        <IconArrowLeft className="size-4" aria-hidden="true" />
        Empresas
      </Link>
      <header className="mb-8 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="truncate text-3xl font-semibold tracking-[-0.04em] text-[var(--admin-petrol)] sm:text-4xl">
            {profile.name}
          </h1>
          <p className="mt-1 text-sm text-muted">{profile.slug}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <StatusBadge active={profile.active} />
          <PlanBadge tier={plan} />
        </div>
      </header>

      {!profile.active ? (
        <div className="mb-6 rounded-2xl border border-[var(--admin-sun)]/40 bg-[var(--admin-sun-soft)] px-5 py-4 text-sm">
          <p className="font-semibold text-[var(--admin-sun-ink)]">Acesso bloqueado</p>
          <p className="mt-1 text-muted">
            Ninguém desta empresa entra no Kommex enquanto ela estiver inativa. Vendas, estoque e cadastros continuam guardados.
          </p>
        </div>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.5fr)_minmax(20rem,1fr)]">
        <div className="grid content-start gap-6">
          <Card>
            <h2 className="text-lg font-semibold tracking-tight">Acesso do proprietário</h2>
            <p className="mt-1 text-sm text-muted">
              Nome da empresa e e-mail usados para entrar no Kommex instalado.
            </p>
            <form action={updateOrganizationAction} className="mt-5 grid gap-5">
              <input type="hidden" name="organizationId" value={id} />
              <div className="grid gap-5 md:grid-cols-2">
                <Field id="company" label="Empresa" required>
                  <Input id="company" name="company" required minLength={2} maxLength={160} defaultValue={profile.name} />
                </Field>
                <Field id="owner-email" label="E-mail de entrada" required>
                  <Input id="owner-email" name="email" type="email" required defaultValue={owner?.email ?? ''} />
                </Field>
              </div>
              {owner ? (
                <input type="hidden" name="password" value="" />
              ) : (
                <Field id="owner-password" label="Senha" hint="A empresa ainda não tem proprietário. Esta senha cria o acesso." required>
                  <Input id="owner-password" name="password" type="password" required minLength={8} autoComplete="new-password" />
                </Field>
              )}
              <div>
                <SubmitButton>Salvar</SubmitButton>
              </div>
            </form>
          </Card>

          <Card>
            <h2 className="text-lg font-semibold tracking-tight">Contas da empresa</h2>
            <p className="mt-1 text-sm text-muted">Quem entra no Kommex desta empresa e com qual função.</p>
            <ul className="mt-5 divide-y divide-border">
              {[...owners, ...staff].map((account) => (
                <Person key={account.id} account={account} organizationId={id} />
              ))}
            </ul>
            {accounts.length === 0 ? <p className="mt-4 text-sm text-muted">Nenhuma conta nesta empresa.</p> : null}

            <details className="group mt-6 rounded-2xl border border-border">
              <summary className="cursor-pointer list-none px-4 py-3 text-sm font-semibold text-primary">
                Adicionar conta
              </summary>
              <form action={createAccountAction} className="grid gap-5 border-t border-border p-4">
                <input type="hidden" name="organizationId" value={id} />
                <div className="grid gap-5 md:grid-cols-2">
                  <Field id="account-name" label="Nome" required>
                    <Input id="account-name" name="name" required minLength={2} maxLength={160} />
                  </Field>
                  <Field id="account-email" label="E-mail" required>
                    <Input id="account-email" name="email" type="email" required />
                  </Field>
                  <Field id="account-password" label="Senha inicial" required>
                    <Input id="account-password" name="password" type="password" required minLength={8} autoComplete="new-password" />
                  </Field>
                  <Field id="account-role" label="Função">
                    <Select id="account-role" name="role" defaultValue="CASHIER">
                      {STORE_FUNCTIONS.map((item) => (
                        <option key={item.role} value={item.role}>
                          {item.name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>
                <label className="flex items-center gap-2 text-sm">
                  <input name="owner" type="checkbox" className="size-4 accent-[var(--primary)]" />
                  Também é proprietário desta empresa
                </label>
                <div>
                  <SubmitButton pendingLabel="Adicionando...">Adicionar</SubmitButton>
                </div>
              </form>
            </details>
          </Card>
        </div>

        <div className="grid content-start gap-6">
          <Card>
            <h2 className="text-lg font-semibold tracking-tight">Plano</h2>
            <form action={setCompanyPlanAction} className="mt-4 grid gap-4">
              <input type="hidden" name="organizationId" value={id} />
              <Field id="company-plan" label="Plano da empresa">
                <Select id="company-plan" name="plan" defaultValue={plan ?? ''}>
                  <option value="">Sem plano</option>
                  {PLAN_TIERS.map((tier) => (
                    <option key={tier} value={tier}>
                      {PLAN_NAMES[tier]}
                    </option>
                  ))}
                </Select>
              </Field>
              <div>
                <SubmitButton variant="secondary">Salvar plano</SubmitButton>
              </div>
            </form>
          </Card>

          <Card>
            <h2 className="text-lg font-semibold tracking-tight">Redefinir senha</h2>
            <p className="mt-1 text-sm text-muted">
              Troca a senha de entrada do proprietário{owner ? ` (${owner.email})` : ''}. A senha atual não aparece em lugar nenhum.
            </p>
            {owner ? (
              <form action={resetOwnerPasswordAction} className="mt-4 grid gap-4">
                <input type="hidden" name="organizationId" value={id} />
                <Field id="reset-password" label="Nova senha" hint="Pelo menos 8 caracteres." required>
                  <Input id="reset-password" name="password" type="password" required minLength={8} autoComplete="new-password" />
                </Field>
                <Field id="reset-confirm" label="Repita a nova senha" required>
                  <Input id="reset-confirm" name="confirm" type="password" required minLength={8} autoComplete="new-password" />
                </Field>
                <div>
                  <ConfirmSubmit
                    label="Redefinir senha"
                    title="Redefinir a senha?"
                    message={`A senha antiga de ${owner.email} deixa de funcionar. Passe a nova senha ao proprietário.`}
                    variant="secondary"
                  />
                </div>
              </form>
            ) : (
              <p className="mt-4 text-sm text-muted">Crie o acesso do proprietário primeiro.</p>
            )}
          </Card>

          <Card>
            <h2 className="text-lg font-semibold tracking-tight">Acesso da empresa</h2>
            <p className="mt-1 text-sm text-muted">
              {profile.active
                ? 'Desativar bloqueia a entrada de todas as contas. Nada é apagado.'
                : 'Ativar libera a entrada de novo, com os mesmos dados de antes.'}
            </p>
            <form action={setCompanyActiveAction} className="mt-4">
              <input type="hidden" name="organizationId" value={id} />
              <input type="hidden" name="active" value={profile.active ? 'false' : 'true'} />
              {profile.active ? (
                <ConfirmSubmit
                  label="Desativar empresa"
                  title={`Desativar ${profile.name}?`}
                  message="Todas as contas desta empresa ficam sem acesso ao Kommex, inclusive quem já estiver usando. Os dados continuam guardados e voltam ao ativar."
                  danger
                />
              ) : (
                <ConfirmSubmit
                  label="Ativar empresa"
                  title={`Ativar ${profile.name}?`}
                  message="As contas ativas desta empresa voltam a entrar no Kommex."
                  variant="primary"
                />
              )}
            </form>
          </Card>

          <Card>
            <h2 className="text-lg font-semibold tracking-tight">Cadastro na loja</h2>
            <dl className="mt-4 grid gap-3 text-sm">
              {[
                ['Documento', profile.document],
                ['E-mail da empresa', profile.email],
                ['Telefone', profile.phone],
                ['Cidade', profile.city ? `${profile.city}${profile.state ? ` / ${profile.state}` : ''}` : null],
                ['Regime', profile.tax_regime],
              ].map(([label, value]) => (
                <div key={label} className="flex justify-between gap-4">
                  <dt className="text-muted">{label}</dt>
                  <dd className="truncate text-right font-medium">{value || 'Não informado'}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-4 text-xs text-muted">O cadastro fiscal completo é feito dentro do Kommex da empresa.</p>
          </Card>
        </div>
      </div>
    </>
  );
}

function Person({ account, organizationId }: { account: AccountRow; organizationId: string }) {
  return (
    <li className="py-4 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate font-semibold">{account.name}</p>
          <p className="truncate text-sm text-muted">{account.email}</p>
        </div>
        <div className="flex items-center gap-2">
          <span
            className={
              account.role === 'OWNER'
                ? 'rounded-full bg-[var(--admin-petrol-soft)] px-2.5 py-0.5 text-xs font-semibold text-[var(--admin-petrol)]'
                : 'rounded-full bg-surface-subtle px-2.5 py-0.5 text-xs font-medium text-muted'
            }
          >
            {roleLabel(account.role, account.role_name)}
          </span>
          {!account.active ? <StatusBadge active={false} /> : null}
          <form action={deleteAccountAction}>
            <input type="hidden" name="organizationId" value={organizationId} />
            <input type="hidden" name="userId" value={account.id} />
            <ConfirmSubmit
              label="Remover"
              title={`Remover ${account.name}?`}
              message="Esta pessoa deixa de entrar nesta empresa."
              variant="ghost"
              danger
              confirmLabel="Remover acesso"
            />
          </form>
        </div>
      </div>
      <details className="mt-2">
        <summary className="cursor-pointer text-sm font-medium text-primary">Editar</summary>
        <form action={updateAccountAction} className="mt-4 grid gap-4 rounded-2xl bg-surface-subtle p-4">
          <input type="hidden" name="organizationId" value={organizationId} />
          <input type="hidden" name="userId" value={account.id} />
          <div className="grid gap-4 md:grid-cols-2">
            <Field id={`name-${account.id}`} label="Nome" required>
              <Input id={`name-${account.id}`} name="name" required minLength={2} defaultValue={account.name} />
            </Field>
            <Field id={`email-${account.id}`} label="E-mail" required>
              <Input id={`email-${account.id}`} name="email" type="email" required defaultValue={account.email} />
            </Field>
            <Field id={`password-${account.id}`} label="Nova senha" hint="Em branco mantém a atual.">
              <Input id={`password-${account.id}`} name="password" type="password" minLength={8} autoComplete="new-password" />
            </Field>
            <Field id={`role-${account.id}`} label="Função">
              <Select id={`role-${account.id}`} name="role" defaultValue={account.role === 'OWNER' ? 'ADMIN' : account.role}>
                {STORE_FUNCTIONS.map((item) => (
                  <option key={item.role} value={item.role}>
                    {item.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input name="owner" type="checkbox" defaultChecked={account.role === 'OWNER'} className="size-4 accent-[var(--primary)]" />
            Proprietário desta empresa
          </label>
          <div>
            <SubmitButton variant="secondary">Salvar conta</SubmitButton>
          </div>
        </form>
      </details>
    </li>
  );
}
