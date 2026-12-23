'use client';

import { IconMenu2, IconX } from '@tabler/icons-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';

import { LogoMark } from '@/components/layout/logo-mark';
import { ThemeToggle } from '@/components/layout/theme-toggle';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/styles';

const navLinks = [
  { href: '/#recursos', label: 'Recursos', match: null },
  { href: '/planos', label: 'Planos', match: '/planos' },
  { href: '/download', label: 'Download', match: '/download' },
];

export function SiteHeader(): React.ReactNode {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  return (
    <header className="sticky top-0 z-30 border-b border-border bg-surface">
      <div className="mx-auto flex min-h-[4.75rem] w-full max-w-[1600px] items-center justify-between gap-6 px-5 sm:px-8 lg:px-12 xl:px-16">
        <Link
          href="/"
          className="flex items-center gap-3 rounded-full py-1 pr-2"
          onClick={() => setOpen(false)}
        >
          <LogoMark className="size-9 shrink-0" />
          <span className="text-[1.4rem] font-semibold tracking-[-0.04em] text-foreground">
            kommex
          </span>
        </Link>

        <nav className="hidden items-center gap-2 md:flex" aria-label="Navegação principal">
          {navLinks.map((link) => {
            const active = link.match !== null && pathname === link.match;
            return (
              <Link
                key={link.href}
                href={link.href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'rounded-full px-4 py-2 text-sm font-semibold transition-colors',
                  active
                    ? 'bg-primary-soft text-primary'
                    : 'text-muted hover:bg-primary-soft hover:text-primary',
                )}
              >
                {link.label}
              </Link>
            );
          })}
        </nav>

        <div className="flex items-center gap-2.5">
          <ThemeToggle />
          <Button asChild className="hidden min-h-10 px-6 sm:inline-flex">
            <Link href="/entrar">Entrar</Link>
          </Button>
          <button
            type="button"
            className="grid size-10 place-items-center rounded-full text-muted hover:bg-surface-subtle hover:text-foreground md:hidden"
            aria-expanded={open}
            aria-label={open ? 'Fechar menu' : 'Abrir menu'}
            onClick={() => setOpen((value) => !value)}
          >
            {open ? <IconX className="size-5" /> : <IconMenu2 className="size-5" />}
          </button>
        </div>
      </div>

      {open ? (
        <nav
          className="border-t border-border bg-surface px-5 py-4 md:hidden"
          aria-label="Navegação móvel"
        >
          <div className="flex flex-col gap-1.5">
            {navLinks.map((link) => {
              const active = link.match !== null && pathname === link.match;
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'rounded-2xl px-4 py-3 text-sm font-semibold transition-colors',
                    active
                      ? 'bg-primary-soft text-primary'
                      : 'text-foreground hover:bg-primary-soft hover:text-primary',
                  )}
                  onClick={() => setOpen(false)}
                >
                  {link.label}
                </Link>
              );
            })}
            <Button asChild className="mt-2 w-full sm:hidden">
              <Link href="/entrar" onClick={() => setOpen(false)}>
                Entrar
              </Link>
            </Button>
          </div>
        </nav>
      ) : null}
    </header>
  );
}
