import { redirect } from 'next/navigation';

import { loginAction } from '@/app/admin/actions';
import { assertSystemSession } from '@/lib/platform/panel';
import { readOperatorId } from '@/lib/platform/session';

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ erro?: string }>;
}) {
  const operatorId = await readOperatorId();
  if (operatorId && (await assertSystemSession(operatorId).catch(() => false))) redirect('/admin');
  const { erro } = await searchParams;
  return (
    <main className="login">
      <section className="card login-card">
        <p className="muted">Kommex</p>
        <h1>Painel do sistema</h1>
        <p className="muted">
          Só o proprietário do Kommex entra aqui. As contas criadas neste painel são de cada empresa e entram no programa instalado.
        </p>
        {erro ? <p className="notice">{erro}</p> : null}
        <form className="stack" action={loginAction}>
          <label>
            E-mail
            <input name="email" type="email" autoComplete="username" required />
          </label>
          <label>
            Senha
            <input name="password" type="password" autoComplete="current-password" required />
          </label>
          <button type="submit">Entrar</button>
        </form>
      </section>
    </main>
  );
}
