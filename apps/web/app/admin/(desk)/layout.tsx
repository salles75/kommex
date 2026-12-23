import { IconLogout } from '@tabler/icons-react';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Suspense } from 'react';

import { logoutAction } from '@/app/admin/actions';
import { Flash } from '@/app/admin/ui';
import { LogoMark } from '@/components/layout/logo-mark';
import { ThemeToggle } from '@/components/layout/theme-toggle';
import { hasSystemSession } from '@/lib/platform/guard';

import { AdminNav } from './nav';

export const dynamic = 'force-dynamic';

export default async function DeskLayout({ children }: { children: React.ReactNode }) {
  if (!(await hasSystemSession())) redirect('/admin/login');
  return (
    <div className="lg:grid lg:min-h-screen lg:grid-cols-[17rem_minmax(0,1fr)]">
      <aside className="sticky top-0 z-20 border-b border-border bg-rail/95 backdrop-blur lg:flex lg:h-screen lg:flex-col lg:border-r lg:border-b-0 lg:bg-rail">
        <div className="flex items-center justify-between gap-3 px-4 pt-4 pb-3 lg:px-5 lg:pt-6 lg:pb-6">
          <Link href="/admin" className="flex items-center gap-3">
            <LogoMark className="size-10" />
            <span className="leading-tight">
              <span className="block text-xl font-semibold tracking-[-0.04em] text-[var(--admin-petrol)]">kommex</span>
              <span className="block text-xs font-medium text-muted">Painel do sistema</span>
            </span>
          </Link>
          <div className="flex items-center gap-1 lg:hidden">
            <ThemeToggle />
            <form action={logoutAction}>
              <button
                type="submit"
                className="grid size-10 place-items-center rounded-full text-muted hover:bg-surface-subtle hover:text-foreground"
                aria-label="Sair"
                title="Sair"
              >
                <IconLogout className="size-5" aria-hidden="true" />
              </button>
            </form>
          </div>
        </div>
        <div className="px-3 pb-3 lg:flex-1 lg:px-4 lg:pb-0">
          <AdminNav />
        </div>
        <div className="hidden items-center justify-between gap-2 border-t border-border px-4 py-4 lg:flex">
          <ThemeToggle />
          <form action={logoutAction}>
            <button
              type="submit"
              className="inline-flex min-h-10 items-center gap-2 rounded-full px-4 text-sm font-medium text-muted hover:bg-surface-subtle hover:text-foreground"
            >
              <IconLogout className="size-4" aria-hidden="true" />
              Sair
            </button>
          </form>
        </div>
      </aside>
      <main className="min-w-0">
        <div className="mx-auto w-full max-w-[1600px] px-4 py-6 sm:px-6 sm:py-8 lg:px-10 lg:py-10 2xl:px-14">
          <Suspense fallback={null}>
            <Flash />
          </Suspense>
          {children}
        </div>
      </main>
    </div>
  );
}
