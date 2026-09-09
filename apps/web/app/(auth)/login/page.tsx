import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';

import { LoginForm } from '@/components/auth/login-form';
import { AUTH_COOKIE_NAME } from '@/lib/auth';

export const metadata = {
  title: 'Entrar',
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}): Promise<React.ReactNode> {
  if ((await cookies()).has(AUTH_COOKIE_NAME)) redirect('/dashboard');
  const requested = (await searchParams).next;
  const destination =
    requested?.startsWith('/') && !requested.startsWith('//') ? requested : '/dashboard';

  return (
    <main className="grid min-h-screen lg:grid-cols-[minmax(0,1fr)_minmax(28rem,0.72fr)]">
      <section className="hidden bg-[#101828] p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="flex items-center gap-3">
          <span className="grid size-10 place-items-center rounded-lg bg-primary text-xl font-bold">
            K
          </span>
          <span className="text-xl font-semibold">Kommex</span>
        </div>
        <div className="max-w-xl">
          <p className="text-sm font-semibold uppercase tracking-[0.18em] text-blue-300">
            Gestão integrada
          </p>
          <h1 className="mt-4 text-4xl font-semibold leading-tight">
            Controle clientes, produtos, estoque e vendas com clareza.
          </h1>
          <p className="mt-5 text-lg leading-relaxed text-slate-300">
            Um ambiente único para a operação comercial da sua organização.
          </p>
        </div>
        <p className="text-sm text-slate-400">
          Seus dados de acesso são protegidos por sessão segura.
        </p>
      </section>

      <section className="flex items-center justify-center bg-background p-5 sm:p-10">
        <div className="w-full max-w-md">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <span className="grid size-10 place-items-center rounded-lg bg-primary text-xl font-bold text-white">
              K
            </span>
            <span className="text-xl font-semibold">Kommex</span>
          </div>
          <div className="rounded-2xl border bg-surface p-6 shadow-card sm:p-8">
            <h2 className="text-2xl font-semibold tracking-tight">Acesse sua conta</h2>
            <p className="mt-2 text-sm text-muted">Informe a organização e suas credenciais.</p>
            <LoginForm destination={destination} />
          </div>
        </div>
      </section>
    </main>
  );
}
