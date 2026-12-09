import Link from 'next/link';

import { createOrganizationAction } from '@/app/actions';
import { PanelError, listOrganizations, type OrganizationRow } from '@/lib/panel';

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ erro?: string; q?: string }>;
}) {
  const { erro, q } = await searchParams;
  let tenants: OrganizationRow[] = [];
  let failure = erro ?? '';
  try {
    tenants = await listOrganizations(q ?? '');
  } catch (error) {
    failure = error instanceof PanelError || error instanceof Error ? error.message : 'Não foi possível ler as empresas.';
  }
  const owners = tenants.filter((tenant) => tenant.owner_email).length;
  return (
    <>
      <div className="top">
        <div>
          <h1>Empresas</h1>
          <p className="muted">Cada empresa é um tenant. O proprietário dela entra no Kommex instalado. Este painel continua só seu.</p>
        </div>
      </div>
      {failure ? <p className="notice">{failure}</p> : null}
      <div className="stats">
        <div>
          <strong>{tenants.length}</strong>
          <span className="muted">empresas</span>
        </div>
        <div>
          <strong>{owners}</strong>
          <span className="muted">com proprietário</span>
        </div>
      </div>
      <form className="search" action="/" style={{ marginBottom: 16, maxWidth: 360 }}>
        <input name="q" defaultValue={q ?? ''} placeholder="Buscar empresa ou e-mail do proprietário" />
      </form>
      <div className="grid">
        <div className="cards">
          {tenants.map((tenant) => (
            <Link className="card tenant-card" key={tenant.id} href={`/organizations/${tenant.id}`}>
              <div className="row">
                <strong>{tenant.name}</strong>
                <span className={tenant.active ? 'tag ok' : 'tag'}>{tenant.active ? 'Ativa' : 'Inativa'}</span>
              </div>
              <span className="muted">{tenant.slug}</span>
              <span>{tenant.owner_name ?? 'Sem proprietário'}</span>
              <span className="muted">{tenant.owner_email ?? 'Conta do proprietário ainda não criada'}</span>
              <span className="muted">
                {tenant.accounts} contas
                {tenant.city ? ` · ${tenant.city}${tenant.state ? `/${tenant.state}` : ''}` : ''}
              </span>
            </Link>
          ))}
          {tenants.length === 0 ? <p className="muted">Nenhuma empresa com esse filtro.</p> : null}
        </div>
        <form className="card stack" action={createOrganizationAction}>
          <h2>Nova empresa</h2>
          <p className="muted">O proprietário é da empresa, não deste painel.</p>
          <label>
            Empresa
            <input name="company" required minLength={2} maxLength={160} />
          </label>
          <label>
            Nome do proprietário
            <input name="ownerName" required minLength={2} maxLength={160} />
          </label>
          <label>
            E-mail de entrada
            <input name="email" type="email" required />
          </label>
          <label>
            Senha inicial
            <input name="password" type="password" required minLength={8} autoComplete="new-password" />
          </label>
          <button type="submit">Criar tenant</button>
        </form>
      </div>
    </>
  );
}
