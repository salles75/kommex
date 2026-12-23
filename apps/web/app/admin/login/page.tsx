import { IconShieldLock } from '@tabler/icons-react';
import { redirect } from 'next/navigation';

import { loginAction } from '@/app/admin/actions';
import { SubmitButton } from '@/app/admin/ui';
import { LogoMark } from '@/components/layout/logo-mark';
import { ThemeToggle } from '@/components/layout/theme-toggle';
import { Field, Input } from '@/components/ui/fields';
import { InlineAlert } from '@/components/ui/feedback';
import { hasSystemSession } from '@/lib/platform/guard';

export const metadata = { title: 'Painel do sistema' };

export const dynamic = 'force-dynamic';

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ erro?: string }> }) {
  if (await hasSystemSession()) redirect('/admin');
  const { erro } = await searchParams;
  return (
    <main className="grid min-h-screen bg-background lg:grid-cols-[minmax(0,1.05fr)_minmax(26rem,0.9fr)]">
      <section className="hidden bg-primary-soft px-12 py-14 lg:flex lg:flex-col lg:justify-between">
        <span className="flex w-fit items-center gap-3">
          <LogoMark className="size-11" />
          <span className="text-2xl font-semibold tracking-[-0.04em] text-foreground">kommex</span>
        </span>
        <div className="max-w-xl">
          <p className="text-sm font-semibold text-primary">Painel do sistema</p>
          <h1 className="mt-4 text-5xl font-semibold leading-[1.08] tracking-[-0.04em]">
            Empresas, planos e downloads em um lugar só.
          </h1>
          <p className="mt-5 max-w-md text-lg leading-relaxed text-muted">
            Crie as empresas que usam o Kommex, defina o plano de cada uma e publique a versão do instalador.
          </p>
        </div>
        <p className="flex items-center gap-2 text-sm text-muted">
          <IconShieldLock className="size-4 text-[var(--admin-mint-ink)]" aria-hidden="true" />
          Acesso exclusivo do proprietário do Kommex.
        </p>
      </section>

      <section className="relative flex items-center justify-center px-5 py-10 sm:px-10">
        <div className="absolute top-4 right-4">
          <ThemeToggle />
        </div>
        <div className="w-full max-w-md">
          <span className="mb-8 flex w-fit items-center gap-3 lg:hidden">
            <LogoMark className="size-11" />
            <span className="text-2xl font-semibold tracking-[-0.04em] text-foreground">kommex</span>
          </span>
          <div className="rounded-3xl border border-border bg-surface px-6 py-8 shadow-card sm:px-8">
            <h2 className="text-3xl font-semibold tracking-tight">Entrar no painel</h2>
            <p className="mt-2 text-sm text-muted">
              As contas das empresas não entram aqui. Elas usam o programa instalado.
            </p>
            <form action={loginAction} className="mt-7 grid gap-5">
              {erro ? <InlineAlert>{erro}</InlineAlert> : null}
              <Field id="admin-email" label="E-mail" required>
                <Input id="admin-email" name="email" type="email" autoComplete="username" required />
              </Field>
              <Field id="admin-password" label="Senha" required>
                <Input id="admin-password" name="password" type="password" autoComplete="current-password" required />
              </Field>
              <SubmitButton className="w-full" pendingLabel="Entrando...">
                Entrar
              </SubmitButton>
            </form>
          </div>
        </div>
      </section>
    </main>
  );
}
