import Link from 'next/link';
import { redirect } from 'next/navigation';

import { logoutAction } from '@/app/admin/actions';
import { assertSystemSession, listOrganizations } from '@/lib/platform/panel';
import { readOperatorId } from '@/lib/platform/session';

export default async function DeskLayout({ children }: { children: React.ReactNode }) {
  const operatorId = await readOperatorId();
  if (!operatorId || !(await assertSystemSession(operatorId).catch(() => false))) {
    redirect('/admin/login');
  }
  const tenants = await listOrganizations().catch(() => []);
  return (
    <div className="shell">
      <aside className="side">
        <div className="brand">
          <div>
            <strong>Kommex</strong>
            <div className="muted">Sistema</div>
          </div>
          <form action={logoutAction}>
            <button className="ghost" type="submit">
              Sair
            </button>
          </form>
        </div>
        <nav className="nav">
          <Link href="/admin">Visão geral</Link>
          {tenants.map((tenant) => (
            <Link key={tenant.id} href={`/admin/organizations/${tenant.id}`}>
              <strong>{tenant.name}</strong>
              <span className="muted">{tenant.owner_name ?? 'Sem proprietário'}</span>
            </Link>
          ))}
        </nav>
      </aside>
      <section className="content">{children}</section>
    </div>
  );
}
