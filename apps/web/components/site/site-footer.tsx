import Link from 'next/link';

import { LogoMark } from '@/components/layout/logo-mark';

export function SiteFooter(): React.ReactNode {
  return (
    <footer className="border-t border-border bg-surface">
      <div className="mx-auto w-full max-w-[1600px] px-5 py-12 sm:px-8 lg:px-12 xl:px-16">
        <div className="flex flex-col gap-8 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-3.5">
            <LogoMark className="size-10 shrink-0" />
            <div>
              <p className="text-lg font-semibold leading-tight tracking-[-0.04em] text-foreground">
                kommex
              </p>
              <p className="mt-1 text-sm text-muted">
                Vendas, estoque, finanças e marketplaces em um só lugar.
              </p>
            </div>
          </div>

          <nav
            className="flex flex-wrap items-center gap-x-7 gap-y-2 text-sm font-semibold text-muted"
            aria-label="Rodapé"
          >
            <Link href="/" className="hover:text-primary">
              Início
            </Link>
            <Link href="/#recursos" className="hover:text-primary">
              Recursos
            </Link>
            <Link href="/planos" className="hover:text-primary">
              Planos
            </Link>
            <Link href="/download" className="hover:text-primary">
              Download
            </Link>
            <Link href="/entrar" className="text-primary hover:text-primary-hover">
              Entrar
            </Link>
          </nav>
        </div>

        <div className="mt-8 flex flex-col gap-2 border-t border-border pt-6 text-xs text-muted sm:flex-row sm:items-center sm:justify-between">
          <p>Kommex</p>
          <p>Cada empresa vê só os próprios dados.</p>
        </div>
      </div>
    </footer>
  );
}
