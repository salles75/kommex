import { cookies } from 'next/headers';
import Link from 'next/link';
import { redirect } from 'next/navigation';

import { LoginForm, type LoginCompany } from '@/components/auth/login-form';
import { LogoMark } from '@/components/layout/logo-mark';
import { AUTH_COOKIE_NAME } from '@/lib/auth';
import { authenticatedBackendRequest, backendUrl } from '@/lib/server/backend';

export const metadata = {
  title: 'Entrar',
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}): Promise<React.ReactNode> {
  if ((await cookies()).has(AUTH_COOKIE_NAME)) {
    let valid = false;
    try {
      const session = await authenticatedBackendRequest('/api/v1/me');
      valid = session.ok;
    } catch {
      valid = false;
    }
    if (valid) redirect('/dashboard');
    redirect('/api/auth/logout?next=/entrar');
  }
  const requested = (await searchParams).next;
  const destination =
    requested?.startsWith('/') && !requested.startsWith('//') ? requested : '/dashboard';
  const company = await loadCompany();

  return (
    <main className="grid min-h-screen bg-background lg:grid-cols-[minmax(0,1.05fr)_minmax(26rem,0.9fr)]">
      <section className="relative hidden overflow-hidden bg-primary-soft px-12 py-14 text-foreground lg:flex lg:flex-col lg:justify-between">
        <Link href="/" className="flex w-fit items-center gap-3">
          <LogoMark className="size-11" />
          <span className="text-2xl font-semibold tracking-[-0.04em] text-foreground">kommex</span>
        </Link>
        <div className="max-w-xl">
          <p className="text-sm font-semibold text-primary">Vendas, estoque e finanças no mesmo lugar</p>
          <h1 className="mt-4 text-5xl font-semibold leading-[1.08] tracking-[-0.04em]">
            A rotina da empresa, leve e à mão.
          </h1>
          <p className="mt-5 max-w-md text-lg leading-relaxed text-muted">
            Pedido, caixa, estoque e títulos no mesmo fluxo. O que a operação precisa, sem tela pesada.
          </p>
        </div>
        <p className="text-sm text-muted">Sessão protegida. Cada empresa vê só os próprios dados.</p>
      </section>

      <section className="flex items-center justify-center px-5 py-10 sm:px-10">
        <div className="w-full max-w-md">
          <Link href="/" className="mb-8 flex w-fit items-center gap-3 lg:hidden">
            <LogoMark className="size-11" />
            <span className="text-2xl font-semibold tracking-[-0.04em] text-foreground">kommex</span>
          </Link>
          <div className="rounded-3xl border border-border bg-surface px-6 py-8 shadow-card sm:px-8">
            <h2 className="text-3xl font-semibold tracking-tight">Entrar</h2>
            <p className="mt-2 text-sm text-muted">
              Use o e-mail e a senha que o administrador da empresa passou.
            </p>
            <LoginForm destination={destination} company={company} />
          </div>
        </div>
      </section>
    </main>
  );
}

async function loadCompany(): Promise<LoginCompany | null> {
  try {
    const response = await fetch(backendUrl('/api/v1/auth/company'), {
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    const payload = (await response.json().catch(() => null)) as {
      name?: unknown;
      slug?: unknown;
      needsAdmin?: unknown;
    } | null;
    if (
      response.ok &&
      payload &&
      typeof payload.name === 'string' &&
      payload.name.trim() &&
      typeof payload.slug === 'string' &&
      typeof payload.needsAdmin === 'boolean'
    ) {
      return { name: payload.name, slug: payload.slug };
    }
  } catch {
    return null;
  }
  return null;
}
