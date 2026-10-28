'use client';

import type { MarketIntelligenceReport, MarketListingInsight, Product } from '@kommex/contracts';
import { IconChevronDown } from '@tabler/icons-react';
import Link from 'next/link';
import { useCallback, useState } from 'react';

import { Button } from '@/components/ui/button';
import { ErrorState, InlineAlert, LoadingState } from '@/components/ui/feedback';
import { Field, Input, Select } from '@/components/ui/fields';
import { Card, PageHeader } from '@/components/ui/page';
import { usePermission } from '@/lib/access';
import { ApiError, apiFetch } from '@/lib/api';
import { formatCurrency, formatNumber } from '@/lib/format';
import { useResource } from '@/lib/use-resource';
import { ListingPreview } from '../listing-photos';

function money(value: string | null): string {
  if (value == null) return 'Não informado';
  const amount = Number(value);
  return Number.isFinite(amount) ? formatCurrency(amount) : value;
}

function percent(value: string | null, digits = 2): string {
  if (value == null) return 'Não informada';
  const amount = Number(value);
  return Number.isFinite(amount)
    ? `${amount.toLocaleString('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits })}%`
    : value;
}

function decimalInput(value: number | string): string {
  return String(value).replace('.', ',');
}

export default function MarketIntelligencePage(): React.ReactNode {
  const access = usePermission('marketplace.manage');
  const loader = useCallback(() => apiFetch<Product[]>('products'), []);
  const catalog = useResource(loader, 'products');
  const [query, setQuery] = useState('');
  const [price, setPrice] = useState('');
  const [cost, setCost] = useState('');
  const [productId, setProductId] = useState('');
  const [link, setLink] = useState('');
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [report, setReport] = useState<MarketIntelligenceReport | null>(null);

  async function search(event?: React.FormEvent, nextQuery?: string) {
    event?.preventDefault();
    const q = (nextQuery ?? query).trim();
    setPending(true);
    setFailure(null);
    try {
      const params = new URLSearchParams();
      if (q) params.set('q', q);
      if (price.trim()) params.set('price', price.trim());
      if (cost.trim()) params.set('cost', cost.trim());
      if (productId) params.set('productId', productId);
      if (link.trim()) params.set('link', link.trim());
      const next = await apiFetch<MarketIntelligenceReport>(`marketplace/intelligence?${params.toString()}`);
      setReport(next);
      if (nextQuery) setQuery(nextQuery);
      else if (!q && next.query) setQuery(next.query);
    } catch (caught) {
      setFailure(caught instanceof ApiError ? caught.message : 'Não foi possível consultar o mercado.');
    } finally {
      setPending(false);
    }
  }

  if (!access.ready) return <LoadingState />;
  if (!access.allowed) return <ErrorState message="Sua função não administra os marketplaces." />;

  const products = catalog.data ?? [];

  return (
    <div className="flex min-h-full w-full min-w-0 flex-col gap-4 overflow-x-clip">
      <PageHeader
        title="Inteligência de mercado"
        description="Menor, média e maior preço da pesquisa, e a margem do seu preço."
        actions={
          <Button type="button" variant="secondary" asChild>
            <Link href="/marketplace">Anúncios</Link>
          </Button>
        }
      />
      <form
        autoComplete="off"
        className={`grid w-full content-start gap-3 rounded-2xl border border-border bg-surface p-4 shadow-card sm:grid-cols-2 xl:grid-cols-4 ${report ? '' : 'min-h-0 flex-1'}`}
        onSubmit={(event) => void search(event)}
      >
        <Field id="market-query" label="O que vender" info="Use o nome como o comprador busca. Dois caracteres já consultam a categoria.">
          <Input id="market-query" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Ex.: cadeira gamer" />
        </Field>
        <Field id="market-product" label="Produto" info="Opcional. Preenche a busca com o nome e usa o custo e o preço cadastrados quando os campos abaixo ficam vazios.">
          <Select
            id="market-product"
            value={productId}
            onChange={(event) => {
              const id = event.target.value;
              setProductId(id);
              const product = products.find((item) => item.id === id);
              if (!product) return;
              setQuery(product.name);
              setPrice(decimalInput(product.price));
              if (product.costPrice != null) setCost(decimalInput(product.costPrice));
            }}
          >
            <option value="">Escolher do cadastro</option>
            {products.map((product) => (
              <option key={product.id} value={product.id}>
                {product.sku} · {product.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="market-price" label="Seu preço" info="Se ficar vazio e a busca achar anúncios, a conta usa a mediana dos preços observados.">
          <Input id="market-price" inputMode="decimal" value={price} onChange={(event) => setPrice(event.target.value)} placeholder="0,00" />
        </Field>
        <Field id="market-cost" label="Seu custo" info="O que você paga na mercadoria, sem frete. Sem este valor a tela mostra a tarifa, mas não o lucro.">
          <Input id="market-cost" inputMode="decimal" value={cost} onChange={(event) => setCost(event.target.value)} placeholder="0,00" />
        </Field>
        <div className="sm:col-span-2 xl:col-span-4">
          <Field id="market-link" label="Link do anúncio" info="Cole um anúncio de qualquer loja. A leitura pega o nome e o preço publicados na página e pesquisa referências parecidas.">
            <Input id="market-link" inputMode="url" value={link} onChange={(event) => setLink(event.target.value)} placeholder="https://..." />
          </Field>
        </div>
        <div className="sm:col-span-2 xl:col-span-4">
          <Button type="submit" disabled={pending || (query.trim().length < 2 && !price.trim() && link.trim().length < 8)}>
            {pending ? 'Consultando...' : 'Analisar'}
          </Button>
        </div>
      </form>
      {failure ? <InlineAlert>{failure}</InlineAlert> : null}
      {report ? (
        <div className="min-h-0 flex-1">
          <ReportView report={report} onSuggest={(term) => void search(undefined, term)} />
        </div>
      ) : null}
    </div>
  );
}

function ReportView({
  report,
  onSuggest,
}: {
  report: MarketIntelligenceReport;
  onSuggest: (term: string) => void;
}): React.ReactNode {
  const category = report.discovery;
  const topOpportunity = report.opportunities[0];

  return (
    <div className="min-w-0 space-y-3">
      <Card className="grid min-w-0 gap-6 p-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0">
          {report.reference ? (
            <ListingCompare reference={report.reference} />
          ) : (
            <>
              <p className="text-xs font-medium text-muted">Categoria</p>
              <h2 className="mt-1 text-2xl font-semibold tracking-[-0.03em]">
                {category?.categoryName ?? 'Nenhuma categoria encontrada'}
              </h2>
              <p className="mt-2 text-sm text-muted">
                {category
                  ? `${formatNumber(category.listingCount)} anúncios na categoria`
                  : 'Tente um nome mais parecido com o que o comprador busca.'}
              </p>
            </>
          )}
          {report.reference && category ? <p className="mt-4 text-sm text-muted">{category.categoryName}</p> : null}
          {report.summary.priceMin ? (
            <>
              <div className="mt-5 grid grid-cols-3 gap-3">
                <PriceFigure label="Menor" value={report.summary.priceMin} />
                <PriceFigure label="Média" value={report.summary.priceAverage} />
                <PriceFigure label="Maior" value={report.summary.priceMax} />
              </div>
              <p className="mt-2 text-sm text-muted">{priceCaption(report)}</p>
            </>
          ) : null}
        </div>
        <div className="grid content-start gap-3 sm:grid-cols-2 lg:grid-cols-1">
          <ProfitGlance side={report.profitability.classic} />
          <ProfitGlance side={report.profitability.premium} />
        </div>
      </Card>

      {report.suggestions.length ? (
        <div className="flex flex-wrap gap-2">
          {report.suggestions.map((term) => (
            <Button key={term} type="button" variant="secondary" className="min-h-9 rounded-full px-3 text-xs" onClick={() => onSuggest(term)}>
              {term}
            </Button>
          ))}
        </div>
      ) : null}

      <Fold
        title="Concorrentes"
        hint={category ? `${formatNumber(report.siblings.length)} categorias vizinhas` : 'Sem categoria para comparar'}
      >
        {report.summary.priceMin ? (
          <p className="mb-4 max-w-prose text-sm leading-6 text-muted">
            A faixa de preço já está no resumo.
            {report.summary.freeShippingShare ? ` Frete grátis em ${percent(report.summary.freeShippingShare, 0)} da amostra.` : ''}
          </p>
        ) : (
          <p className="mb-4 max-w-prose text-sm leading-6 text-muted">
            Sem a conta, a comparação possível é o tamanho de cada categoria vizinha.
          </p>
        )}
        <SiblingBars siblings={report.siblings} currentId={category?.categoryId ?? null} />
        {report.competitors.length ? (
          <ul className="mt-4 divide-y divide-border">
            {report.competitors.map((seller) => (
              <li key={seller.sellerName} className="flex items-baseline justify-between gap-3 py-3 text-sm">
                <span className="min-w-0 font-medium">{seller.sellerName}</span>
                <span className="shrink-0 text-right text-muted">
                  {formatNumber(seller.listings)} anúncios · {money(seller.priceMin)}
                  {seller.priceMin === seller.priceMax ? '' : `–${money(seller.priceMax)}`}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </Fold>

      <Fold
        title="Oportunidades"
        hint={topOpportunity ? `${topOpportunity.title} · ${topOpportunity.score}` : 'Nenhum sinal além da busca'}
      >
        {report.opportunities.length === 0 ? (
          <p className="text-sm text-muted">Informe um termo de busca e, se puder, o custo.</p>
        ) : (
          <ul className="divide-y divide-border">
            {report.opportunities.map((item) => (
              <li key={`${item.listingId ?? 'categoria'}-${item.title}`} className="py-3 first:pt-0 last:pb-0">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="font-medium">{item.title}</span>
                  <span className="shrink-0 tabular-nums text-sm text-muted">{item.score}</span>
                </div>
                <p className="mt-1 max-w-prose text-sm leading-6 text-muted">{item.reason}</p>
                {item.permalink ? (
                  <a className="mt-1 inline-block text-sm font-semibold text-primary" href={item.permalink} target="_blank" rel="noreferrer">
                    Abrir anúncio
                  </a>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Fold>

      <Fold
        title="Mais vendidos"
        hint={report.bestSellers.length ? `${formatNumber(report.bestSellers.length)} com quantidade publicada` : 'Quantidade não publicada'}
      >
        {report.bestSellers.length === 0 ? (
          <p className="max-w-prose text-sm leading-6 text-muted">
            Nenhum anúncio desta consulta mostra quantos vendeu. A lista fica vazia para não inventar esse número.
          </p>
        ) : (
          <ListingList listings={report.bestSellers} />
        )}
      </Fold>

      {report.listings.length ? (
        <Fold title="Amostra de anúncios" hint={`${formatNumber(report.listings.length)} anúncios`}>
          <ListingList listings={report.listings} />
        </Fold>
      ) : null}

      <Fold title="Como a conta é feita" hint="Tarifa, o que é público e o que fica de fora">
        <div className="max-w-prose space-y-3 text-sm leading-6 text-muted">
          <p>{report.profitability.notice}</p>
          {report.profitability.position ? <p>{report.profitability.position}</p> : null}
          {report.limitation ? <p>{report.limitation}</p> : null}
          <p>{report.source}</p>
        </div>
      </Fold>
    </div>
  );
}

function shownPrice(value: string | null): string {
  return value == null ? '—' : money(value);
}

function priceCaption(report: MarketIntelligenceReport): string {
  if (!report.summary.priceAverage) return 'A pesquisa não devolveu preços de outros anúncios.';
  const sample = formatNumber(report.summary.sampleSize);
  if (report.summary.priceAverageBasis === 'published_sales') {
    return `Menor e maior dos ${sample} anúncios. A média pesa o preço pelas vendas que o anúncio publica.`;
  }
  return `Menor, média e maior dos ${sample} anúncios da pesquisa.`;
}

function ListingCompare({ reference }: { reference: NonNullable<MarketIntelligenceReport['reference']> }): React.ReactNode {
  return (
    <div>
      <div className="grid grid-cols-2 gap-6">
        <PriceFigure label="No anúncio" value={reference.price} large />
        <PriceFigure label="Seu preço" value={reference.yourPrice} large />
      </div>
      <p className="mt-3 text-sm text-muted">{comparisonText(reference)}</p>
      <a className="mt-1 block truncate text-sm text-primary" href={reference.url} target="_blank" rel="noreferrer">
        {reference.title}
      </a>
      <p className="truncate text-xs text-muted">{reference.site}</p>
    </div>
  );
}

function comparisonText(reference: NonNullable<MarketIntelligenceReport['reference']>): string {
  if (reference.compared === 'equal') return 'Seu preço é o mesmo deste anúncio.';
  if (reference.compared === 'below' && reference.difference) {
    return `Seu preço está ${money(reference.difference)} abaixo deste anúncio.`;
  }
  if (reference.compared === 'above' && reference.difference) {
    return `Seu preço está ${money(reference.difference)} acima deste anúncio.`;
  }
  return reference.note ?? 'O preço deste anúncio não veio na consulta.';
}

function PriceFigure({
  label,
  value,
  large = false,
}: {
  label: string;
  value: string | null;
  large?: boolean;
}): React.ReactNode {
  return (
    <div className="min-w-0">
      <p className="text-xs font-medium text-muted">{label}</p>
      <p className={`mt-1 truncate font-semibold tabular-nums tracking-[-0.03em] ${large ? 'text-3xl' : 'text-base sm:text-lg'}`}>
        {shownPrice(value)}
      </p>
    </div>
  );
}

function Fold({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: React.ReactNode;
}): React.ReactNode {
  return (
    <details className="group min-w-0 rounded-2xl border border-border bg-surface shadow-card">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-4 py-3.5 outline-none focus-visible:ring-2 focus-visible:ring-primary [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">
          <span className="block font-semibold">{title}</span>
          {hint ? <span className="mt-0.5 block truncate text-xs text-muted">{hint}</span> : null}
        </span>
        <IconChevronDown className="size-4 shrink-0 text-muted transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="border-t border-border px-4 py-4">{children}</div>
    </details>
  );
}

function ProfitGlance({ side }: { side: MarketIntelligenceReport['profitability']['classic'] }): React.ReactNode {
  if (!side) {
    return (
      <div className="rounded-xl bg-surface-subtle px-4 py-4">
        <p className="text-sm text-muted">Informe um preço para ver o lucro.</p>
      </div>
    );
  }
  return (
    <div className="rounded-xl bg-surface-subtle px-4 py-3">
      <p className="text-xs font-medium text-muted">{side.label}</p>
      <p className={`mt-1 text-2xl font-semibold tabular-nums tracking-[-0.03em] ${side.belowCost ? 'text-danger' : ''}`}>
        {side.profit == null ? money(side.receives) : money(side.profit)}
      </p>
      <p className="text-xs text-muted">{side.profit == null ? 'você recebe, sem o custo' : `lucro · margem ${percent(side.marginPercent)}`}</p>
      <details className="mt-2">
        <summary className="cursor-pointer list-none text-xs font-semibold text-primary [&::-webkit-details-marker]:hidden">
          Ver a conta
        </summary>
        <dl className="mt-2 space-y-1 text-sm">
          <Row label="Preço" value={money(side.price)} />
          <Row label="Tarifa" value={`${money(side.feeAmount)}${side.feePercent ? ` (${percent(side.feePercent, 0)})` : ''}`} />
          <Row label="Você recebe" value={money(side.receives)} />
          <Row label="Custo" value={money(side.cost)} />
          <Row label="Lucro" value={money(side.profit)} />
          <Row label="Margem" value={percent(side.marginPercent)} />
        </dl>
        {side.belowCost ? <p className="mt-2 text-xs text-danger">O custo mais a tarifa passa do preço.</p> : null}
      </details>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }): React.ReactNode {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-muted">{label}</dt>
      <dd className="font-medium tabular-nums">{value}</dd>
    </div>
  );
}

function SiblingBars({
  siblings,
  currentId,
}: {
  siblings: MarketIntelligenceReport['siblings'];
  currentId: string | null;
}): React.ReactNode {
  const [expanded, setExpanded] = useState(false);
  if (!siblings.length) return <p className="text-sm text-muted">Sem categorias vizinhas nesta consulta.</p>;
  const visible = expanded ? siblings : siblings.slice(0, 4);
  return (
    <div>
      <ul className="space-y-3">
        {visible.map((slice) => {
          const share = Number(slice.sharePercent);
          const width = Number.isFinite(share) ? Math.min(100, Math.max(2, share)) : 2;
          const current = slice.id === currentId;
          return (
            <li key={slice.id}>
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className={`min-w-0 truncate ${current ? 'font-semibold' : ''}`}>{slice.name}</span>
                <span className="shrink-0 tabular-nums text-muted">
                  {formatNumber(slice.listingCount)} · {percent(slice.sharePercent, 1)}
                </span>
              </div>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-background">
                <div className={`h-full rounded-full ${current ? 'bg-primary' : 'bg-primary/45'}`} style={{ width: `${width}%` }} />
              </div>
            </li>
          );
        })}
      </ul>
      {siblings.length > 4 ? (
        <button type="button" className="mt-3 text-sm font-semibold text-primary" onClick={() => setExpanded((value) => !value)}>
          {expanded ? 'Mostrar menos' : `Mostrar mais ${siblings.length - 4}`}
        </button>
      ) : null}
    </div>
  );
}

function ListingList({ listings }: { listings: MarketListingInsight[] }): React.ReactNode {
  const [expanded, setExpanded] = useState(false);
  const visible = expanded ? listings : listings.slice(0, 3);
  return (
    <div>
      <ul className="divide-y divide-border">
        {visible.map((listing) => (
          <li key={listing.id} className="flex gap-3 py-3 first:pt-0 last:pb-0">
            {listing.thumbnail ? (
              <ListingPreview src={listing.thumbnail} className="h-12 w-12 shrink-0 rounded-lg object-cover" />
            ) : null}
            <div className="min-w-0 text-sm">
              <a className="font-medium text-primary" href={listing.permalink} target="_blank" rel="noreferrer">
                {listing.title}
              </a>
              <p className="mt-0.5 text-muted">
                {money(listing.price)} · {listing.sellerName}
                {listing.soldQuantity == null ? '' : ` · ${formatNumber(listing.soldQuantity)} vendas`}
              </p>
              <p className="text-muted">
                Receberia {money(listing.receives)}
                {listing.profit == null ? '' : ` · lucro ${money(listing.profit)}`}
              </p>
            </div>
          </li>
        ))}
      </ul>
      {listings.length > 3 ? (
        <button type="button" className="mt-3 text-sm font-semibold text-primary" onClick={() => setExpanded((value) => !value)}>
          {expanded ? 'Mostrar menos' : `Mostrar mais ${listings.length - 3}`}
        </button>
      ) : null}
    </div>
  );
}
