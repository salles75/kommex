import Link from 'next/link';
import { notFound } from 'next/navigation';

import { createAccountAction, deleteAccountAction, updateAccountAction, updateOrganizationAction } from '@/app/admin/actions';
import { ConfirmSubmit } from '@/app/admin/confirm-submit';
import { STORE_FUNCTIONS, isUuid } from '@/lib/platform/functions';
import { listAccounts, tenantOwner, tenantProfile } from '@/lib/platform/panel';

function roleLabel(role: string, roleName: string | null): string {
  if (role === 'OWNER') return 'Proprietário';
  return roleName ?? role;
}

export default async function OrganizationPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ erro?: string }>;
}) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const profile = await tenantProfile(id);
  if (!profile) notFound();
  const { erro } = await searchParams;
  const owner = await tenantOwner(id);
  const accounts = await listAccounts(id);
  const owners = accounts.filter((account) => account.role === 'OWNER');
  const staff = accounts.filter((account) => account.role !== 'OWNER');
  return (
    <>
      <p className="muted">
        <Link href="/admin">Empresas</Link>
      </p>
      <div className="top">
        <div>
          <h1>{profile.name}</h1>
          <p className="muted">{profile.slug}</p>
        </div>
        <span className={profile.active ? 'tag ok' : 'tag'}>{profile.active ? 'Ativa' : 'Inativa'}</span>
      </div>
      {erro ? <p className="notice">{erro}</p> : null}
      <form className="card stack" action={updateOrganizationAction} style={{ marginBottom: 16, maxWidth: 480 }}>
        <h2>Editar empresa</h2>
        <p className="muted">Altere o nome, o e-mail de entrada ou a senha. Senha em branco mantém a atual.</p>
        <input type="hidden" name="organizationId" value={id} />
        <label>
          Empresa
          <input name="company" required minLength={2} maxLength={160} defaultValue={profile.name} />
        </label>
        <label>
          E-mail
          <input name="email" type="email" required defaultValue={owner?.email ?? ''} autoComplete="off" />
        </label>
        <label>
          Senha
          <input
            name="password"
            type="password"
            minLength={owner ? undefined : 8}
            required={!owner}
            autoComplete="new-password"
            placeholder={owner ? 'Deixe em branco para manter' : 'Obrigatória para criar o acesso'}
          />
        </label>
        <button type="submit">Salvar</button>
      </form>
      <div className="grid">
        <article className="card">
          <h2>Proprietário</h2>
          {owners.length === 0 ? <p>Esta empresa ainda não tem proprietário.</p> : null}
          {owners.map((account) => (
            <Person key={account.id} account={account} organizationId={id} />
          ))}
        </article>
        <article className="card">
          <h2>Cadastro na loja</h2>
          <p>Documento: {profile.document || 'não informado'}</p>
          <p>E-mail da empresa: {profile.email || 'não informado'}</p>
          <p>Telefone: {profile.phone || 'não informado'}</p>
          <p>
            Cidade: {profile.city || 'não informada'}
            {profile.state ? ` / ${profile.state}` : ''}
          </p>
          <p>Regime: {profile.tax_regime || 'não informado'}</p>
          <p className="muted">Filial inicial: Matriz. O cadastro fiscal completo continua dentro do Kommex da empresa.</p>
        </article>
      </div>
      <div className="grid" style={{ marginTop: 16 }}>
        <article className="card">
          <h2>Equipe</h2>
          {staff.length === 0 ? <p className="muted">Nenhuma outra conta nesta empresa.</p> : null}
          {staff.map((account) => (
            <Person key={account.id} account={account} organizationId={id} />
          ))}
        </article>
        <form className="card stack" action={createAccountAction}>
          <h2>Nova conta da empresa</h2>
          <input type="hidden" name="organizationId" value={id} />
          <label>
            Nome
            <input name="name" required minLength={2} maxLength={160} />
          </label>
          <label>
            E-mail
            <input name="email" type="email" required />
          </label>
          <label>
            Senha inicial
            <input name="password" type="password" required minLength={8} autoComplete="new-password" />
          </label>
          <label className="check">
            <input name="owner" type="checkbox" />
            Também é proprietário desta empresa
          </label>
          <label>
            Função
            <select name="role" defaultValue="CASHIER">
              {STORE_FUNCTIONS.map((item) => (
                <option key={item.role} value={item.role}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          <button type="submit">Adicionar</button>
        </form>
      </div>
    </>
  );
}

function Person({
  account,
  organizationId,
}: {
  account: { id: string; name: string; email: string; role: string; role_name: string | null };
  organizationId: string;
}) {
  return (
    <div className="person">
      <div>
        <strong>{account.name}</strong>
        <div className="muted">{account.email}</div>
        <span className={account.role === 'OWNER' ? 'tag owner' : 'tag staff'}>{roleLabel(account.role, account.role_name)}</span>
      </div>
      <form action={deleteAccountAction}>
        <input type="hidden" name="organizationId" value={organizationId} />
        <input type="hidden" name="userId" value={account.id} />
        <ConfirmSubmit label="Excluir" message={`Excluir o acesso de ${account.name} nesta empresa?`} />
      </form>
      <details>
        <summary>Editar</summary>
        <form className="stack" action={updateAccountAction}>
          <input type="hidden" name="organizationId" value={organizationId} />
          <input type="hidden" name="userId" value={account.id} />
          <label>
            Nome
            <input name="name" required minLength={2} defaultValue={account.name} />
          </label>
          <label>
            E-mail
            <input name="email" type="email" required defaultValue={account.email} />
          </label>
          <label>
            Nova senha
            <input name="password" type="password" minLength={8} autoComplete="new-password" />
          </label>
          <label className="check">
            <input name="owner" type="checkbox" defaultChecked={account.role === 'OWNER'} />
            Proprietário desta empresa
          </label>
          <label>
            Função
            <select name="role" defaultValue={account.role === 'OWNER' ? 'ADMIN' : account.role}>
              {STORE_FUNCTIONS.map((item) => (
                <option key={item.role} value={item.role}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          <button type="submit">Salvar</button>
        </form>
      </details>
    </div>
  );
}
