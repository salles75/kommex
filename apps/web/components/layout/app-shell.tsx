'use client';

import {
  BadgePercent,
  Boxes,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Package,
  ScrollText,
  ShoppingBasket,
  ShoppingCart,
  Sun,
  Truck,
  Undo2,
  Users,
  Warehouse,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, useSyncExternalStore } from 'react';

import { canSession, normalizeSession, readApiMessage } from '@/lib/api';
import { initials } from '@/lib/format';
import { cn } from '@/lib/styles';
import type { SessionUserView } from '@/lib/types';

const navigation: Array<{
  href: string;
  label: string;
  icon: typeof LayoutDashboard;
  permission?: string;
}> = [
  { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/clientes', label: 'Clientes', icon: Users },
  { href: '/produtos', label: 'Produtos', icon: Package },
  { href: '/fornecedores', label: 'Fornecedores', icon: Truck },
  { href: '/precos', label: 'Preços', icon: BadgePercent },
  { href: '/estoque', label: 'Estoque', icon: Boxes },
  { href: '/compras', label: 'Compras', icon: ShoppingBasket },
  { href: '/vendas', label: 'Vendas', icon: ShoppingCart },
  { href: '/devolucoes', label: 'Devoluções', icon: Undo2 },
  { href: '/wms', label: 'WMS', icon: Warehouse },
  { href: '/auditoria', label: 'Auditoria', icon: ScrollText, permission: 'audit.read' },
];

export function AppShell({ children }: { children: React.ReactNode }): React.ReactNode {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [user, setUser] = useState<SessionUserView | null>(null);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);
  const currentSection =
    navigation.find((item) => pathname === item.href || pathname.startsWith(`${item.href}/`))
      ?.label ?? 'Kommex';

  useEffect(() => {
    const controller = new AbortController();
    async function loadSession() {
      try {
        const response = await fetch('/api/auth/session', {
          cache: 'no-store',
          signal: controller.signal,
        });
        const payload = (await response.json()) as unknown;
        if (response.status === 401) {
          router.replace(`/login?next=${encodeURIComponent(pathname)}`);
          return;
        }
        if (!response.ok) throw new Error(readApiMessage(payload));
        setUser(normalizeSession(payload));
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return;
        setSessionError(
          error instanceof Error ? error.message : 'Não foi possível carregar a sessão.',
        );
      }
    }
    void loadSession();
    return () => controller.abort();
  }, [pathname, router]);

  async function logout() {
    setLoggingOut(true);
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } finally {
      router.replace('/login');
      router.refresh();
    }
  }

  return (
    <div className="min-h-screen bg-background">
      <a
        href="#conteudo-principal"
        className="fixed left-3 top-3 z-[70] -translate-y-20 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white focus:translate-y-0"
      >
        Ir para o conteúdo
      </a>

      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 border-r bg-surface lg:flex lg:flex-col">
        <Brand />
        <Navigation pathname={pathname} user={user} />
        <div className="mt-auto border-t p-4">
          <Organization user={user} error={sessionError} />
        </div>
      </aside>

      {mobileOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button
            type="button"
            className="absolute inset-0 bg-slate-950/55"
            aria-label="Fechar menu"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative flex h-full w-[min(20rem,85vw)] flex-col border-r bg-surface shadow-2xl">
            <div className="flex items-center justify-between border-b pr-3">
              <Brand />
              <button
                type="button"
                className="grid size-10 place-items-center rounded-lg text-muted hover:bg-surface-subtle"
                aria-label="Fechar menu"
                onClick={() => setMobileOpen(false)}
              >
                <X className="size-5" />
              </button>
            </div>
            <Navigation pathname={pathname} user={user} onNavigate={() => setMobileOpen(false)} />
            <div className="mt-auto border-t p-4">
              <Organization user={user} error={sessionError} />
            </div>
          </aside>
        </div>
      ) : null}

      <div className="lg:pl-64">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b bg-surface/95 px-4 backdrop-blur sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              className="grid size-10 place-items-center rounded-lg text-muted hover:bg-surface-subtle lg:hidden"
              aria-label="Abrir menu"
              aria-expanded={mobileOpen}
              onClick={() => setMobileOpen(true)}
            >
              <Menu className="size-5" />
            </button>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">{currentSection}</p>
              <p className="truncate text-xs text-muted">
                {user?.organization?.name ??
                  (sessionError ? 'Sessão indisponível' : 'Carregando organização...')}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1 sm:gap-2">
            <ThemeToggle />
            {user ? (
              <span
                className="grid size-9 place-items-center rounded-full bg-primary-soft text-xs font-bold text-primary"
                title={user.name}
              >
                {initials(user.name)}
              </span>
            ) : null}
            <button
              type="button"
              className="grid size-10 place-items-center rounded-lg text-muted hover:bg-surface-subtle hover:text-foreground disabled:opacity-50"
              aria-label="Sair"
              title="Sair"
              disabled={loggingOut}
              onClick={logout}
            >
              <LogOut className="size-5" />
            </button>
          </div>
        </header>
        <main id="conteudo-principal" className="mx-auto w-full max-w-[1600px] p-3 sm:p-4 lg:p-5">
          {children}
        </main>
      </div>
    </div>
  );
}

function Brand(): React.ReactNode {
  return (
    <Link href="/dashboard" className="flex h-16 items-center gap-3 px-5">
      <span className="grid size-9 place-items-center rounded-lg bg-primary text-lg font-bold text-white">
        K
      </span>
      <span>
        <span className="block font-semibold tracking-tight">Kommex</span>
        <span className="block text-xs text-muted">Gestão empresarial</span>
      </span>
    </Link>
  );
}

function Navigation({
  pathname,
  user,
  onNavigate,
}: {
  pathname: string;
  user: SessionUserView | null;
  onNavigate?: () => void;
}): React.ReactNode {
  const items = navigation.filter((item) => !item.permission || canSession(user, item.permission));
  return (
    <nav className="flex-1 p-3" aria-label="Navegação principal">
      <ul className="space-y-1">
        {items.map((item) => {
          const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={active ? 'page' : undefined}
                onClick={onNavigate}
                className={cn(
                  'flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                  active
                    ? 'bg-primary-soft text-primary'
                    : 'text-muted hover:bg-surface-subtle hover:text-foreground',
                )}
              >
                <item.icon className="size-5" aria-hidden="true" />
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function Organization({
  user,
  error,
}: {
  user: SessionUserView | null;
  error: string | null;
}): React.ReactNode {
  return (
    <div className="min-w-0">
      <p className="truncate text-xs font-medium uppercase tracking-wide text-muted">Organização</p>
      <p className="mt-1 truncate text-sm font-semibold">
        {user?.organization?.name ?? (error ? 'Indisponível' : 'Carregando...')}
      </p>
      {user?.email ? <p className="mt-0.5 truncate text-xs text-muted">{user.email}</p> : null}
    </div>
  );
}

function ThemeToggle(): React.ReactNode {
  const dark = useSyncExternalStore(
    (notify) => {
      window.addEventListener('kommex-theme-change', notify);
      return () => window.removeEventListener('kommex-theme-change', notify);
    },
    () => document.documentElement.dataset.theme === 'dark',
    () => false,
  );

  function toggle() {
    const nextDark = !dark;
    document.documentElement.dataset.theme = nextDark ? 'dark' : 'light';
    localStorage.setItem('kommex-theme', nextDark ? 'dark' : 'light');
    window.dispatchEvent(new Event('kommex-theme-change'));
  }

  return (
    <button
      type="button"
      className="grid size-10 place-items-center rounded-lg text-muted hover:bg-surface-subtle hover:text-foreground"
      aria-label={dark ? 'Ativar tema claro' : 'Ativar tema escuro'}
      title={dark ? 'Tema claro' : 'Tema escuro'}
      onClick={toggle}
    >
      {dark ? <Sun className="size-5" /> : <Moon className="size-5" />}
    </button>
  );
}
