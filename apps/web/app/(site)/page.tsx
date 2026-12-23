import {
  IconBuildingStore,
  IconCash,
  IconPackage,
  IconReceipt,
  IconShield,
  IconShoppingCart,
} from '@tabler/icons-react';
import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';

import { MarketplaceLogos } from '@/components/site/marketplace-logos';
import { Button } from '@/components/ui/button';

export const metadata: Metadata = {
  title: {
    absolute: 'Kommex — A rotina da empresa, leve e à mão',
  },
  description: 'O Kommex é um ERP que reúne vendas, estoque, finanças e marketplaces.',
};

const salesHighlights = [
  {
    title: 'Pedidos',
    description: 'Acompanhe cada venda da criação até a confirmação sem perder histórico.',
  },
  {
    title: 'PDV com atalhos de teclado',
    description: 'Passe produtos, aplique desconto e feche o atendimento rápido no balcão.',
  },
  {
    title: 'Caixa',
    description: 'Controle abertura, sangrias, pagamentos e fechamento do turno.',
  },
  {
    title: 'Devoluções',
    description: 'Registre trocas e devoluções mantendo o saldo e o financeiro certos.',
  },
];

const stockHighlights = [
  {
    title: 'Produtos e preços',
    description: 'Mantenha o catálogo atualizado e organize tabelas de preço por operação.',
  },
  {
    title: 'Compras e fornecedores',
    description: 'Lance entradas de mercadoria e centralize o cadastro de quem abastece a loja.',
  },
  {
    title: 'WMS (endereçamento)',
    description: 'Defina a posição de cada item no depósito para encontrar e separar mais rápido.',
  },
];

const managementItems = [
  'Empresa',
  'Usuários',
  'Funções e permissões',
  'Auditoria',
  'Backup',
  'Impressoras',
  'Câmera',
  'Manual',
];

const marketplacePoints = [
  {
    title: 'Cadastro de itens',
    description: 'Leve produtos do seu catálogo direto para os canais conectados.',
  },
  {
    title: 'Gestão de anúncios',
    description: 'Ajuste anúncios do Mercado Livre, Shopee e Amazon em um só painel.',
  },
  {
    title: 'Vendas e métricas',
    description: 'Acompanhe pedidos e resultados dos canais sem alternar entre abas.',
  },
  {
    title: 'Inteligência de preços',
    description: 'Compare preços e cuide da margem dos seus anúncios direto no Kommex.',
  },
];

export default function HomePage(): React.ReactNode {
  return (
    <main>
      {/* 1. Destaque com print real do painel */}
      <section className="border-b border-border bg-primary-soft">
        <div className="mx-auto grid w-full max-w-[1600px] gap-12 px-5 py-14 sm:px-8 sm:py-20 lg:grid-cols-[minmax(0,0.84fr)_minmax(0,1.16fr)] lg:items-center lg:px-12 xl:gap-16 xl:px-16 xl:py-24">
          <div className="max-w-xl">
            <p className="text-sm font-semibold text-primary">ERP para a rotina da loja</p>
            <h1 className="mt-4 text-4xl font-semibold leading-[1.05] tracking-[-0.04em] text-foreground sm:text-5xl lg:text-[3.5rem] xl:text-[4rem]">
              A rotina da empresa, leve e à mão.
            </h1>
            <p className="mt-6 max-w-[46ch] text-lg leading-relaxed text-muted xl:text-xl">
              O Kommex reúne vendas, estoque, finanças e marketplaces em um único sistema, direto ao
              ponto para a equipe trabalhar sem tela pesada.
            </p>
            <div className="mt-9 flex flex-wrap items-center gap-3.5">
              <Button asChild className="px-7">
                <Link href="/planos">Ver planos</Link>
              </Button>
              <Button asChild variant="secondary" className="px-7">
                <Link href="/download">Baixar</Link>
              </Button>
            </div>
          </div>

          <figure className="overflow-hidden rounded-2xl border border-border bg-surface shadow-[0_20px_48px_-32px_rgb(26_42_50/0.24)]">
            <Image
              src="/screenshots/dashboard.png"
              alt="Tela inicial do Kommex com atalhos de módulos, pedidos confirmados e estoque"
              width={1201}
              height={1266}
              priority
              sizes="(max-width: 1024px) 100vw, 56vw"
              className="aspect-[16/11] w-full object-cover object-top"
            />
          </figure>
        </div>
      </section>

      {/* 2. Vendas e PDV — texto à esquerda, print real à direita */}
      <section id="recursos" className="scroll-mt-20">
        <div className="mx-auto grid w-full max-w-[1600px] gap-12 px-5 py-16 sm:px-8 sm:py-24 lg:grid-cols-[minmax(0,0.86fr)_minmax(0,1.14fr)] lg:items-center lg:px-12 xl:gap-20 xl:px-16">
          <div className="max-w-xl">
            <div className="flex items-center gap-3">
              <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-[var(--area-vendas-bg)] text-[var(--area-vendas-ink)]">
                <IconShoppingCart className="size-5" aria-hidden="true" />
              </span>
              <span className="text-sm font-semibold text-[var(--area-vendas-ink)]">Vendas</span>
            </div>

            <h2 className="mt-5 text-3xl font-semibold leading-[1.1] tracking-[-0.03em] text-foreground sm:text-4xl xl:text-[2.75rem]">
              Balcão rápido e pedidos organizados
            </h2>
            <p className="mt-4 max-w-[50ch] text-base leading-relaxed text-muted xl:text-lg">
              Do caixa cheio na hora de pico ao controle de trocas, tudo fica conectado para você
              fechar vendas sem travar a fila.
            </p>

            <dl className="mt-8 grid gap-x-8 gap-y-6 border-t border-border pt-7 sm:grid-cols-2">
              {salesHighlights.map((item) => (
                <div key={item.title}>
                  <dt className="text-base font-semibold text-foreground">{item.title}</dt>
                  <dd className="mt-1.5 text-sm leading-relaxed text-muted">{item.description}</dd>
                </div>
              ))}
            </dl>
          </div>

          <figure className="overflow-hidden rounded-2xl border border-border bg-surface">
            <Image
              src="/screenshots/pdv.png"
              alt="Tela do PDV do Kommex com busca de produto, teclado numérico e atalhos de F1 a F12"
              width={1201}
              height={1266}
              sizes="(max-width: 1024px) 100vw, 55vw"
              className="aspect-[1201/1120] w-full object-cover object-top"
            />
          </figure>
        </div>
      </section>

      {/* 3. Estoque e WMS — print real à esquerda, texto à direita */}
      <section className="border-y border-border bg-surface">
        <div className="mx-auto grid w-full max-w-[1600px] gap-12 px-5 py-16 sm:px-8 sm:py-24 lg:grid-cols-[minmax(0,1.14fr)_minmax(0,0.86fr)] lg:items-center lg:px-12 xl:gap-20 xl:px-16">
          <figure className="order-2 overflow-hidden rounded-2xl border border-border bg-background lg:order-1">
            <Image
              src="/screenshots/estoque.png"
              alt="Tela de estoque do Kommex com saldos, depósitos, localizações e endereçamento WMS"
              width={1201}
              height={1266}
              sizes="(max-width: 1024px) 100vw, 55vw"
              className="aspect-[16/11] w-full object-cover object-top"
            />
          </figure>

          <div className="order-1 max-w-xl lg:order-2">
            <div className="flex items-center gap-3">
              <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-[var(--area-estoque-bg)] text-[var(--area-estoque-ink)]">
                <IconPackage className="size-5" aria-hidden="true" />
              </span>
              <span className="text-sm font-semibold text-[var(--area-estoque-ink)]">Estoque</span>
            </div>

            <h2 className="mt-5 text-3xl font-semibold leading-[1.1] tracking-[-0.03em] text-foreground sm:text-4xl xl:text-[2.75rem]">
              Controle do depósito até a prateleira
            </h2>
            <p className="mt-4 max-w-[50ch] text-base leading-relaxed text-muted xl:text-lg">
              Saiba quanto tem disponível, o que entrou dos fornecedores e em qual endereço cada
              mercadoria está guardada.
            </p>

            <dl className="mt-8 divide-y divide-border border-t border-border">
              {stockHighlights.map((item) => (
                <div key={item.title} className="py-5 first:pt-6 last:pb-0">
                  <dt className="text-base font-semibold text-foreground">{item.title}</dt>
                  <dd className="mt-1 text-sm leading-relaxed text-muted">{item.description}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </section>

      {/* 4. Clientes e finanças · Fiscal · Gestão — faixa editorial limpa */}
      <section className="mx-auto w-full max-w-[1600px] px-5 py-16 sm:px-8 sm:py-24 lg:px-12 xl:px-16">
        <div className="max-w-2xl">
          <p className="text-sm font-semibold text-primary">Outras áreas da operação</p>
          <h2 className="mt-3 text-3xl font-semibold leading-[1.12] tracking-[-0.03em] text-foreground sm:text-4xl xl:text-[2.6rem]">
            Finanças, fiscal e gestão no mesmo ritmo da loja
          </h2>
        </div>

        <div className="mt-12 grid gap-8 lg:grid-cols-3 xl:gap-10">
          {/* Clientes e finanças — Amarelo-sol */}
          <article className="flex flex-col rounded-3xl border border-border bg-surface p-7 xl:p-8">
            <div className="flex items-center gap-3.5">
              <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-[var(--area-financas-bg)] text-[var(--area-financas-ink)]">
                <IconCash className="size-5" aria-hidden="true" />
              </span>
              <h3 className="text-xl font-semibold tracking-[-0.02em] text-foreground">
                Clientes e finanças
              </h3>
            </div>
            <p className="mt-4 max-w-[42ch] text-sm leading-relaxed text-muted sm:text-base">
              Cadastre clientes e acompanhe o financeiro da loja junto com as vendas e compras, sem
              depender de planilhas soltas.
            </p>
            <div className="mt-auto pt-7">
              <div className="flex flex-wrap gap-2 border-t border-border pt-5">
                <span className="rounded-full bg-[var(--area-financas-bg)] px-3.5 py-1.5 text-xs font-semibold text-[var(--area-financas-ink)]">
                  Clientes
                </span>
                <span className="rounded-full bg-[var(--area-financas-bg)] px-3.5 py-1.5 text-xs font-semibold text-[var(--area-financas-ink)]">
                  Finanças
                </span>
              </div>
            </div>
          </article>

          {/* Fiscal — Azul-céu */}
          <article className="flex flex-col rounded-3xl border border-border bg-surface p-7 xl:p-8">
            <div className="flex items-center gap-3.5">
              <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-[var(--area-fiscal-bg)] text-[var(--area-fiscal-ink)]">
                <IconReceipt className="size-5" aria-hidden="true" />
              </span>
              <h3 className="text-xl font-semibold tracking-[-0.02em] text-foreground">Fiscal</h3>
            </div>
            <p className="mt-4 max-w-[42ch] text-sm leading-relaxed text-muted sm:text-base">
              Emita NF-e e NFC-e direto das vendas e consulte relatórios claros para acompanhar o
              resultado do negócio.
            </p>
            <div className="mt-auto pt-7">
              <div className="flex flex-wrap gap-2 border-t border-border pt-5">
                <span className="rounded-full bg-[var(--area-fiscal-bg)] px-3.5 py-1.5 text-xs font-semibold text-[var(--area-fiscal-ink)]">
                  NF-e e NFC-e
                </span>
                <span className="rounded-full bg-[var(--area-fiscal-bg)] px-3.5 py-1.5 text-xs font-semibold text-[var(--area-fiscal-ink)]">
                  Relatórios
                </span>
              </div>
            </div>
          </article>

          {/* Gestão — Lilás */}
          <article className="flex flex-col rounded-3xl border border-border bg-surface p-7 xl:p-8">
            <div className="flex items-center gap-3.5">
              <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-[var(--area-gestao-bg)] text-[var(--area-gestao-ink)]">
                <IconBuildingStore className="size-5" aria-hidden="true" />
              </span>
              <h3 className="text-xl font-semibold tracking-[-0.02em] text-foreground">Gestão</h3>
            </div>
            <p className="mt-4 max-w-[42ch] text-sm leading-relaxed text-muted sm:text-base">
              Configure a empresa, controle o acesso de cada pessoa da equipe e cuide das rotinas de
              apoio da loja.
            </p>
            <ul className="mt-6 grid grid-cols-2 gap-x-4 gap-y-2 border-t border-border pt-5 text-sm font-medium text-foreground">
              {managementItems.map((item) => (
                <li key={item} className="truncate">
                  {item}
                </li>
              ))}
            </ul>
          </article>
        </div>
      </section>

      {/* 5. Marketplaces — logos alinhados + print real */}
      <section className="border-y border-border bg-surface">
        <div className="mx-auto grid w-full max-w-[1600px] gap-12 px-5 py-16 sm:px-8 sm:py-24 lg:grid-cols-[minmax(0,0.88fr)_minmax(0,1.12fr)] lg:items-center lg:px-12 xl:gap-20 xl:px-16">
          <div className="max-w-xl">
            <p className="text-sm font-semibold text-[var(--area-gestao-ink)]">Marketplaces</p>
            <h2 className="mt-3 text-3xl font-semibold leading-[1.1] tracking-[-0.03em] text-foreground sm:text-4xl xl:text-[2.75rem]">
              Anuncie e acompanhe seus canais direto do Kommex
            </h2>
            <p className="mt-4 max-w-[50ch] text-base leading-relaxed text-muted xl:text-lg">
              Cadastre itens e gerencie anúncios no Mercado Livre, Shopee e Amazon sem sair do
              sistema, acompanhando vendas, métricas e inteligência de preços no mesmo lugar.
            </p>

            <div className="mt-8">
              <MarketplaceLogos />
            </div>

            <dl className="mt-8 grid gap-x-8 gap-y-5 border-t border-border pt-7 sm:grid-cols-2">
              {marketplacePoints.map((point) => (
                <div key={point.title}>
                  <dt className="text-sm font-semibold text-foreground">{point.title}</dt>
                  <dd className="mt-1 text-sm leading-relaxed text-muted">{point.description}</dd>
                </div>
              ))}
            </dl>
          </div>

          <figure className="overflow-hidden rounded-2xl border border-border bg-background">
            <Image
              src="/screenshots/marketplace.png"
              alt="Tela de marketplaces do Kommex para anunciar produtos no Mercado Livre, Shopee e Amazon"
              width={1201}
              height={1266}
              sizes="(max-width: 1024px) 100vw, 55vw"
              className="aspect-[16/11] w-full object-cover object-top"
            />
          </figure>
        </div>
      </section>

      {/* 6. Segurança — bloco claro, sem fundo escuro */}
      <section className="mx-auto w-full max-w-[1600px] px-5 py-16 sm:px-8 sm:py-24 lg:px-12 xl:px-16">
        <div className="grid gap-10 rounded-3xl border border-[var(--area-vendas-border)] bg-[var(--area-vendas-bg)] p-8 sm:p-12 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)] lg:items-center xl:p-16">
          <div className="max-w-2xl">
            <div className="flex items-center gap-3">
              <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-surface text-primary">
                <IconShield className="size-5" aria-hidden="true" />
              </span>
              <span className="text-sm font-semibold text-primary">Segurança</span>
            </div>

            <h2 className="mt-5 text-3xl font-semibold leading-[1.12] tracking-[-0.03em] text-foreground sm:text-4xl">
              Cada empresa vê só os próprios dados.
            </h2>
            <p className="mt-4 max-w-[54ch] text-base leading-relaxed text-muted sm:text-lg">
              Os cadastros, vendas e informações financeiras da sua loja ficam separados de qualquer
              outra empresa. Você define as permissões de cada usuário e acompanha as ações pela
              auditoria.
            </p>
          </div>

          <div className="divide-y divide-[var(--area-vendas-border)] rounded-2xl border border-[var(--area-vendas-border)] bg-surface px-6 py-2">
            <div className="py-4">
              <p className="text-sm font-semibold text-foreground">Dados isolados por empresa</p>
              <p className="mt-0.5 text-sm text-muted">
                O login da sua loja abre apenas as informações da sua empresa.
              </p>
            </div>
            <div className="py-4">
              <p className="text-sm font-semibold text-foreground">Funções e permissões</p>
              <p className="mt-0.5 text-sm text-muted">
                Cada pessoa da equipe acessa só os módulos ligados ao trabalho dela.
              </p>
            </div>
            <div className="py-4">
              <p className="text-sm font-semibold text-foreground">Auditoria e backup</p>
              <p className="mt-0.5 text-sm text-muted">
                Histórico das ações registradas e cópia dos dados da operação.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 7. Chamada final */}
      <section className="border-t border-border bg-surface">
        <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-6 px-5 py-16 sm:px-8 lg:flex-row lg:items-center lg:justify-between lg:px-12 xl:px-16 xl:py-20">
          <div className="max-w-xl">
            <h2 className="text-3xl font-semibold tracking-[-0.03em] text-foreground sm:text-4xl">
              Escolha o plano ou baixe o Kommex para sua loja.
            </h2>
            <p className="mt-3 text-base text-muted">
              Confira os módulos de cada plano, veja o instalador ou entre na sua conta.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button asChild className="px-7">
              <Link href="/planos">Ver planos</Link>
            </Button>
            <Button asChild variant="secondary" className="px-7">
              <Link href="/download">Baixar</Link>
            </Button>
            <Button asChild variant="ghost" className="px-5 text-foreground">
              <Link href="/entrar">Entrar</Link>
            </Button>
          </div>
        </div>
      </section>
    </main>
  );
}
