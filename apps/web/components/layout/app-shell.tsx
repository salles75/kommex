'use client';

import {
  IconPercentage,
  IconApps,
  IconBoxMultiple,
  IconLayoutDashboard,
  IconLogout,
  IconMenu2,
  IconMoon,
  IconPackage,
  IconCamera,
  IconPrinter,
  IconNotes,
  IconBasket,
  IconShoppingCart,
  IconReceipt,
  IconBuildingStore,
  IconShield,
  IconSun,
  IconTruck,
  IconArrowBackUp,
  IconUsers,
  IconWallet,
  IconBuildingWarehouse,
  IconArchive,
  IconBook,
  IconKey,
  IconChartBar,
  IconGauge,
  IconWorld,
  IconX,
} from '@tabler/icons-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, type ComponentType } from 'react';

import { LogoMark } from '@/components/layout/logo-mark';
import { NotificationBell } from '@/components/layout/notification-bell';
import { UpdateButton } from '@/components/layout/update-button';
import { canSession } from '@/lib/api';
import { SessionAccessProvider } from '@/lib/access';
import { initials } from '@/lib/format';
import { notePageResume } from '@/lib/page-resume';
import { prefetchRoute, warmShell } from '@/lib/preload';
import { resetResourceCache } from '@/lib/resource-cache';
import { abandonSession, clearSessionCache, loadSession, peekSession, rememberSession } from '@/lib/session';
import { cn } from '@/lib/styles';
import type { SessionUserView } from '@/lib/types';
import { describeFailure } from '@/lib/failure';

type NavItem = {
  href: string;
  label: string;
  icon: ComponentType<{ className?: string; 'aria-hidden'?: boolean | 'true' }>;
  permission?: string;
};

const railNavigation: Array<NavItem & { tone: string }> = [
  { href: '/dashboard', label: 'Início', icon: IconLayoutDashboard, tone: 'bg-white text-[#0c3f48]' },
  { href: '/vendas', label: 'Vendas', icon: IconShoppingCart, tone: 'bg-[#ff9f1c] text-white' },
  { href: '/pdv', label: 'PDV', icon: IconBuildingStore, tone: 'bg-[#14b8a6] text-white' },
  { href: '/estoque', label: 'Estoque', icon: IconBoxMultiple, tone: 'bg-[#ff6b6b] text-white' },
  { href: '/financeiro', label: 'Finanças', icon: IconWallet, tone: 'bg-[#57c46d] text-white' },
  { href: '/clientes', label: 'Clientes', icon: IconUsers, tone: 'bg-[#3d9be9] text-white' },
  {
    href: '/marketplace',
    label: 'Marketplace',
    icon: IconWorld,
    tone: 'bg-[#7c5cbf] text-white',
    permission: 'marketplace.manage',
  },
];

const moreNavigation: Array<{ label: string; items: NavItem[] }> = [
  {
    label: 'Cadastros',
    items: [
      { href: '/produtos', label: 'Produtos', icon: IconPackage },
      { href: '/fornecedores', label: 'Fornecedores', icon: IconTruck },
      { href: '/precos', label: 'Preços', icon: IconPercentage },
    ],
  },
  {
    label: 'Operação',
    items: [
      { href: '/caixa', label: 'Caixa', icon: IconWallet },
      { href: '/compras', label: 'Compras', icon: IconBasket },
      { href: '/devolucoes', label: 'Devoluções', icon: IconArrowBackUp },
      { href: '/wms', label: 'WMS', icon: IconBuildingWarehouse },
    ],
  },
  {
    label: 'Marketplace',
    items: [
      { href: '/marketplace', label: 'Anúncios', icon: IconWorld, permission: 'marketplace.manage' },
      { href: '/marketplace/vendas', label: 'Vendas', icon: IconReceipt, permission: 'marketplace.manage' },
      { href: '/marketplace/metricas', label: 'Métricas', icon: IconGauge, permission: 'marketplace.manage' },
      { href: '/marketplace/inteligencia', label: 'Inteligência', icon: IconChartBar, permission: 'marketplace.manage' },
      { href: '/marketplace/apis', label: 'APIs', icon: IconKey, permission: 'marketplace.manage' },
    ],
  },
  {
    label: 'Gestão',
    items: [
      { href: '/fiscal', label: 'Fiscal', icon: IconNotes },
      { href: '/relatorios', label: 'Relatórios', icon: IconNotes, permission: 'reports.read' },
    ],
  },
  {
    label: 'Sistema',
    items: [
      { href: '/empresa', label: 'Empresa', icon: IconBuildingStore },
      { href: '/impressoras', label: 'Impressoras', icon: IconPrinter, permission: 'organization.write' },
      { href: '/cameras', label: 'Câmera', icon: IconCamera },
      { href: '/funcoes', label: 'Funções', icon: IconShield, permission: 'users.manage' },
      { href: '/usuarios', label: 'Usuários', icon: IconUsers, permission: 'users.manage' },
      { href: '/backup', label: 'Backup', icon: IconArchive, permission: 'organization.write' },
      { href: '/auditoria', label: 'Auditoria', icon: IconNotes, permission: 'audit.read' },
      { href: '/ajuda', label: 'Manual', icon: IconBook },
    ],
  },
];

const navigation = [...railNavigation, ...moreNavigation.flatMap((group) => group.items)];

export function AppShell({
  children,
  initialUser = null,
}: {
  children: React.ReactNode;
  initialUser?: SessionUserView | null;
}): React.ReactNode {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [user, setUser] = useState<SessionUserView | null>(() => initialUser ?? peekSession());
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const modulesPanel = usePresence(moreOpen, 280);
  const currentSection = matchingNav(pathname)?.label ?? 'Kommex';

  useEffect(() => {
    let active = true;
    if (initialUser && peekSession() == null) rememberSession(initialUser);
    function apply(session: Awaited<ReturnType<typeof loadSession>>, failure?: unknown) {
      if (!active) return;
      if (failure) {
        setSessionError(describeFailure(failure, 'Não foi possível carregar a sessão.'));
        return;
      }
      if (!session) {
        abandonSession(pathname);
        return;
      }
      setSessionError(null);
      setUser(session);
    }
    void loadSession()
      .then((session) => apply(session))
      .catch((error: unknown) => apply(null, error));

    function refreshSession() {
      notePageResume();
      void loadSession({ fresh: true })
        .then((session) => apply(session))
        .catch((error: unknown) => apply(null, error));
    }
    function onVisible() {
      if (document.visibilityState !== 'visible') return;
      refreshSession();
    }
    function onUnauthorized() {
      if (!active) return;
      abandonSession(pathname);
    }
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onVisible);
    window.addEventListener('kommex-unauthorized', onUnauthorized);
    window.addEventListener('kommex-session', refreshSession);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onVisible);
      window.removeEventListener('kommex-unauthorized', onUnauthorized);
      window.removeEventListener('kommex-session', refreshSession);
    };
  }, [initialUser, pathname, router]);

  useEffect(() => {
    void prefetchRoute(pathname);
  }, [pathname]);

  useEffect(() => {
    if (!user) return;
    const hrefs = visibleItems(navigation, user, true).map((item) => item.href);
    warmShell(pathname, hrefs, (href) => {
      void router.prefetch(href);
    });
  }, [pathname, router, user]);

  async function logout() {
    setLoggingOut(true);
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } finally {
      clearSessionCache();
      resetResourceCache();
      router.replace('/login');
      router.refresh();
    }
  }

  const sessionReady = user != null || sessionError != null;
  const personName = user?.name?.trim() ?? '';
  const companyName = user?.organization?.name?.trim() ?? '';
  const railHrefs = new Set(railNavigation.map((item) => item.href));
  const moreActive = moreNavigation.some((group) =>
    group.items.some((item) => !railHrefs.has(item.href) && isCurrent(pathname, item.href)),
  );

  return (
    <div className="h-dvh overflow-hidden bg-background print:h-auto print:overflow-visible">
      <a
        href="#conteudo-principal"
        className="fixed left-3 top-3 z-[70] -translate-y-20 rounded-lg bg-[#0c3f48] px-4 py-2 text-sm font-semibold text-white focus:translate-y-0"
      >
        Ir para o conteúdo
      </a>

      <aside className="fixed inset-y-0 left-0 z-40 hidden w-[84px] flex-col items-center bg-[#0c3f48] py-4 print:hidden lg:flex">
        <Link href="/dashboard" aria-label="Início" className="mb-6">
          <LogoMark />
        </Link>
        <nav className="flex min-h-0 flex-1 flex-col items-center gap-1.5 overflow-y-auto" aria-label="Módulos">
          {visibleItems(railNavigation, user, sessionReady).map((item) => (
            <RailLink key={item.href} item={item} pathname={pathname} />
          ))}
          <button
            type="button"
            className={cn(
              'mt-1 grid size-11 place-items-center rounded-2xl transition',
              moreOpen || moreActive
                ? 'bg-white text-[#0c3f48]'
                : 'text-white/75 hover:bg-white/10 hover:text-white',
            )}
            aria-label="Mais módulos"
            title="Mais módulos"
            aria-expanded={moreOpen}
            onClick={() => setMoreOpen((open) => !open)}
          >
            <IconApps className={cn('size-5', moreOpen && 'rotate-90')} />
          </button>
        </nav>
      </aside>

      {modulesPanel.present ? (
        <div className="fixed inset-0 z-50 print:hidden">
          <button
            type="button"
            className="modules-backdrop absolute inset-0 bg-[#0c3f48]/30"
            data-state={modulesPanel.active ? 'open' : 'closed'}
            aria-label="Fechar módulos"
            onClick={() => setMoreOpen(false)}
          />
          <aside
            className="modules-panel absolute bottom-4 left-4 top-4 flex w-[min(20rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-3xl border border-border bg-surface text-foreground shadow-card lg:left-[96px]"
            data-state={modulesPanel.active ? 'open' : 'closed'}
          >
            <div className="flex items-center justify-between px-5 py-4">
              <p className="text-sm font-semibold text-foreground">Módulos</p>
              <button
                type="button"
                className="grid size-9 place-items-center rounded-full text-muted hover:bg-surface-subtle"
                aria-label="Fechar"
                onClick={() => setMoreOpen(false)}
              >
                <IconX className="size-5" />
              </button>
            </div>
            <Navigation pathname={pathname} user={user} ready={sessionReady} onNavigate={() => setMoreOpen(false)} />
          </aside>
        </div>
      ) : null}

      {mobileOpen ? (
        <div className="fixed inset-0 z-50 print:hidden lg:hidden">
          <button
            type="button"
            className="absolute inset-0 bg-[#0c3f48]/35"
            aria-label="Fechar menu"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="mobile-modules relative flex h-full w-[min(20rem,88vw)] flex-col">
            <div className="flex items-center justify-between px-5 py-4">
              <Link href="/dashboard" onClick={() => setMobileOpen(false)} className="flex items-center gap-2">
                <LogoMark />
                <span className="text-lg font-semibold tracking-[-0.04em] text-foreground">kommex</span>
              </Link>
              <button
                type="button"
                className="grid size-10 place-items-center rounded-full text-muted hover:bg-surface-subtle"
                aria-label="Fechar menu"
                onClick={() => setMobileOpen(false)}
              >
                <IconX className="size-5" />
              </button>
            </div>
            <nav className="space-y-1 px-3" aria-label="Módulos">
              {visibleItems(railNavigation, user, sessionReady).map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  prefetch
                  onClick={() => setMobileOpen(false)}
                  onMouseEnter={() => void prefetchRoute(item.href)}
                  onFocus={() => void prefetchRoute(item.href)}
                  className="flex items-center gap-3 rounded-2xl px-2 py-2 text-sm font-medium text-foreground"
                >
                  <span className={cn('grid size-10 place-items-center rounded-xl', item.tone)}>
                    <item.icon className="size-5" aria-hidden="true" />
                  </span>
                  {item.label}
                </Link>
              ))}
            </nav>
            <Navigation pathname={pathname} user={user} ready={sessionReady} onNavigate={() => setMobileOpen(false)} />
          </aside>
        </div>
      ) : null}

      <div className="flex h-dvh min-h-0 flex-col bg-background print:h-auto print:overflow-visible lg:pl-[84px]">
        <header className="z-30 flex h-[72px] shrink-0 items-center justify-between gap-4 border-b border-border bg-surface/90 px-4 backdrop-blur print:hidden">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              className="grid size-10 place-items-center rounded-xl text-muted hover:bg-surface-subtle lg:hidden"
              aria-label="Abrir menu"
              aria-expanded={mobileOpen}
              onClick={() => setMobileOpen(true)}
            >
              <IconMenu2 className="size-5" />
            </button>
            <Link href="/dashboard" className="flex items-center gap-2 lg:hidden">
              <LogoMark className="size-8" />
            </Link>
            <div className="hidden items-center gap-2 lg:flex">
              <span className="text-lg font-semibold tracking-[-0.04em] text-foreground">kommex</span>
              <span className="text-border">/</span>
            </div>
            <p className="truncate text-sm font-medium text-muted">{currentSection}</p>
          </div>
          <div className="flex items-center gap-2">
            <UpdateButton />
            <NotificationBell />
            <ThemeToggle />
            <div className="flex items-center gap-3 rounded-full border border-border bg-surface py-1 pl-1 pr-1.5 shadow-card">
              <span className="grid size-9 place-items-center rounded-full bg-[#0c3f48] text-xs font-semibold text-white">
                {personName ? initials(personName) : '·'}
              </span>
              {personName || companyName ? (
                <Link href="/conta" title={personName} className="hidden min-w-0 rounded-md sm:block">
                  {personName ? (
                    <span className="block max-w-52 truncate text-sm font-semibold leading-tight text-foreground">
                      {personName}
                    </span>
                  ) : null}
                  {companyName ? (
                    <span className="block max-w-52 truncate text-xs text-muted">{companyName}</span>
                  ) : null}
                </Link>
              ) : null}
              <button
                type="button"
                className="grid size-8 place-items-center rounded-full text-muted hover:bg-surface-subtle hover:text-foreground disabled:opacity-50"
                aria-label="Sair"
                disabled={loggingOut}
                onClick={logout}
              >
                <IconLogout className="size-4" />
              </button>
            </div>
          </div>
        </header>
        <main id="conteudo-principal" className="min-h-0 w-full flex-1 overflow-auto px-4 py-4 print:overflow-visible">
          <SessionAccessProvider user={user} ready={user != null || sessionError != null}>
            {children}
          </SessionAccessProvider>
        </main>
      </div>
    </div>
  );
}

function RailLink({
  item,
  pathname,
}: {
  item: NavItem & { tone: string };
  pathname: string;
}): React.ReactNode {
  const active = isCurrent(pathname, item.href);
  return (
    <Link
      href={item.href}
      prefetch
      aria-current={active ? 'page' : undefined}
      aria-label={item.label}
      title={item.label}
      onMouseEnter={() => void prefetchRoute(item.href)}
      onFocus={() => void prefetchRoute(item.href)}
      className="group grid size-12 place-items-center"
    >
      <span
        className={cn(
          'grid size-11 place-items-center rounded-2xl transition',
          active ? item.tone : 'text-white/75 group-hover:bg-white/10 group-hover:text-white',
        )}
      >
        <item.icon className="size-5" aria-hidden="true" />
      </span>
    </Link>
  );
}

function usePresence(open: boolean, duration: number): { present: boolean; active: boolean } {
  const [present, setPresent] = useState(open);
  const [active, setActive] = useState(false);

  useEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let nestedFrame: number | undefined;
    let timeout: number | undefined;
    const frame = requestAnimationFrame(() => {
      if (open) {
        setPresent(true);
        if (reduce) {
          setActive(true);
          return;
        }
        nestedFrame = requestAnimationFrame(() => setActive(true));
        return;
      }
      setActive(false);
      if (reduce) {
        setPresent(false);
        return;
      }
      timeout = window.setTimeout(() => setPresent(false), duration);
    });
    return () => {
      cancelAnimationFrame(frame);
      if (nestedFrame !== undefined) cancelAnimationFrame(nestedFrame);
      if (timeout !== undefined) window.clearTimeout(timeout);
    };
  }, [open, duration]);

  return { present, active };
}

function visibleItems<T extends NavItem>(items: T[], user: SessionUserView | null, ready: boolean): T[] {
  if (!ready) return items;
  return items.filter((item) => !item.permission || canSession(user, item.permission));
}

function matchingNav(pathname: string): NavItem | undefined {
  return [...navigation]
    .filter((item) => pathname === item.href || pathname.startsWith(`${item.href}/`))
    .sort((left, right) => right.href.length - left.href.length)[0];
}

function isCurrent(pathname: string, href: string): boolean {
  return matchingNav(pathname)?.href === href;
}

function Navigation({
  pathname,
  user,
  ready,
  onNavigate,
}: {
  pathname: string;
  user: SessionUserView | null;
  ready: boolean;
  onNavigate?: () => void;
}): React.ReactNode {
  const groups = moreNavigation
    .map((group) => ({ ...group, items: visibleItems(group.items, user, ready) }))
    .filter((group) => group.items.length > 0);
  return (
    <nav className="min-h-0 flex-1 overflow-y-auto px-3 pb-4" aria-label="Demais módulos">
      {groups.map((group) => (
        <div key={group.label} className="mt-5 first:mt-1">
          <p className="px-3 pb-1.5 text-[0.68rem] font-semibold uppercase tracking-[0.14em] text-rail-muted">
            {group.label}
          </p>
          <ul className="space-y-0.5">
            {group.items.map((item) => (
              <li key={item.href}>
                <NavLink item={item} pathname={pathname} onNavigate={onNavigate} />
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function NavLink({
  item,
  pathname,
  onNavigate,
}: {
  item: NavItem;
  pathname: string;
  onNavigate?: () => void;
}): React.ReactNode {
  const active = isCurrent(pathname, item.href);
  return (
    <Link
      href={item.href}
      prefetch
      aria-current={active ? 'page' : undefined}
      onClick={onNavigate}
      onMouseEnter={() => void prefetchRoute(item.href)}
      onFocus={() => void prefetchRoute(item.href)}
      className={cn(
        'flex min-h-10 items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium',
        active
          ? 'bg-primary-soft text-primary'
          : 'text-rail-muted hover:bg-surface-subtle hover:text-rail-foreground',
      )}
    >
      <item.icon className="size-5 shrink-0" aria-hidden="true" />
      {item.label}
    </Link>
  );
}

function ThemeToggle(): React.ReactNode {
  function toggle() {
    const nextDark = document.documentElement.dataset.theme !== 'dark';
    const theme = nextDark ? 'dark' : 'light';
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
    localStorage.setItem('kommex-theme', theme);
    window.dispatchEvent(new Event('kommex-theme-change'));
  }

  return (
    <button
      type="button"
      className="grid size-10 place-items-center rounded-full text-muted hover:bg-surface-subtle hover:text-foreground"
      aria-label="Alternar tema"
      title="Alternar tema"
      onClick={toggle}
    >
      <IconSun className="theme-when-dark size-5" />
      <IconMoon className="theme-when-light size-5" />
    </button>
  );
}
