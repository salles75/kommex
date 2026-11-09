'use client';

import type { MarketIntelligenceReport, MarketListingInsight, Product } from '@kommex/contracts';
import { IconExternalLink, IconSearch } from '@tabler/icons-react';
import Link from 'next/link';
import { useCallback, useState } from 'react';

import { Button } from '@/components/ui/button';
import { ErrorState, InlineAlert, LoadingState } from '@/components/ui/feedback';
import { Field, Input, Select } from '@/components/ui/fields';
import { Badge, Card, PageHeader } from '@/components/ui/page';
import { usePermission } from '@/lib/access';
import { ApiError, apiFetch } from '@/lib/api';
import { formatCurrency, formatNumber } from '@/lib/format';
import { useResource } from '@/lib/use-resource';
import { ListingPreview } from '../listing-photos';
import { describeFailure } from '@/lib/failure';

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
      setFailure(describeFailure(caught, 'Não foi possível consultar o mercado.'));
    } finally {
      setPending(false);
    }
  }

  if (!access.ready) return <LoadingState />;
  if (!access.allowed) return <ErrorState message="Sua função não administra os marketplaces." />;

  const products = catalog.data ?? [];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Inteligência de mercado"
        description="Menor, média e maior preço da pesquisa, e a margem do seu preço depois da tarifa publicada."
        actions={
          <Button type="button" variant="secondary" asChild>
            <Link href="/marketplace">Anúncios</Link>
          </Button>
        }
      />
      <form
        autoComplete="off"
        className="grid w-full content-start gap-4 rounded-2xl border border-border bg-surface p-5 shadow-card sm:grid-cols-2 xl:grid-cols-4"
        onSubmit={(event) => void search(event)}
      >
        <div className="sm:col-span-2 xl:col-span-4">
          <Field id="market-query" label="O que deseja pesquisar no mercado?" info="Use o nome como o comprador busca. Dois caracteres já consultam a categoria.">
            <Input id="market-query" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Ex.: cadeira gamer" />
          </Field>
        </div>
        <div className="sm:col-span-2 xl:col-span-4">
          <Field id="market-product" label="Vincular a produto do cadastro" info="Opcional. Preenche a busca com o nome e usa o custo e o preço cadastrados quando os campos abaixo ficam vazios.">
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
        </div>
        <Field id="market-price" label="Seu preço de venda" info="Se ficar vazio e a busca achar anúncios, a conta usa a mediana dos preços observados.">
          <Input id="market-price" inputMode="decimal" value={price} onChange={(event) => setPrice(event.target.value)} placeholder="0,00" />
        </Field>
        <Field id="market-cost" label="Seu custo do produto" info="O que você paga na mercadoria, sem frete. Sem este valor a tela mostra a tarifa, mas não o lucro.">
          <Input id="market-cost" inputMode="decimal" value={cost} onChange={(event) => setCost(event.target.value)} placeholder="0,00" />
        </Field>
        <div className="sm:col-span-2 xl:col-span-4">
          <Field id="market-link" label="Link direto de anúncio do concorrente" info="Cole um anúncio de qualquer loja. A leitura pega o nome e o preço publicados na página e pesquisa referências parecidas.">
            <Input id="market-link" inputMode="url" value={link} onChange={(event) => setLink(event.target.value)} placeholder="https://..." />
          </Field>
        </div>
        <div className="sm:col-span-2 xl:col-span-4">
          <Button type="submit" disabled={pending || (query.trim().length < 2 && !price.trim() && link.trim().length < 8)}>
            <IconSearch className="size-4" />
            {pending ? 'Consultando...' : 'Analisar mercado'}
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
  const classic = report.profitability.classic;
  const marginWidth = classic?.marginPercent == null ? 0 : Math.min(100, Math.max(0, Number(classic.marginPercent)));

  return (
    <div className="min-w-0 space-y-4">
      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="Menor preço" value={shownPrice(report.summary.priceMin)} hint={priceCaption(report)} />
        <Kpi label="Preço médio" value={shownPrice(report.summary.priceAverage)} hint={averageHint(report)} />
        <Kpi label="Maior preço" value={shownPrice(report.summary.priceMax)} hint={category ? category.categoryName : 'Sem categoria nesta busca'} />
        <Kpi
          label="Margem no Clássico"
          value={classic?.marginPercent == null ? 'Sem margem' : percent(classic.marginPercent)}
          hint={
            classic?.profit == null
              ? 'Informe preço e custo. A conta desconta a tarifa publicada. Frete, imposto e publicidade ficam de fora.'
              : `Lucro ${money(classic.profit)} depois da tarifa e do custo.`
          }
          tone={classic?.belowCost ? 'danger' : classic?.profit != null ? 'success' : 'default'}
        />
      </section>

      <Card className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">Onde o seu preço fica</h2>
          {report.reference?.compared ? <CompareBadge compared={report.reference.compared} /> : null}
        </div>
        <p className="mt-2 max-w-prose text-sm leading-6 text-muted">
          {report.profitability.position ?? report.profitability.notice}
        </p>
        {classic?.marginPercent != null ? (
          <div className="mt-4">
            <div className="mb-1 flex justify-between text-xs text-muted">
              <span>Margem no Clássico</span>
              <span className="tabular-nums">{percent(classic.marginPercent)}</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-background">
              <div
                className={`h-full rounded-full ${classic.belowCost ? 'bg-danger-solid' : 'bg-success'}`}
                style={{ width: `${Number.isFinite(marginWidth) ? marginWidth : 0}%` }}
              />
            </div>
          </div>
        ) : null}
        {report.reference ? (
          <div className="mt-4 border-t border-dashed border-border pt-4">
            <ListingCompare reference={report.reference} />
          </div>
        ) : null}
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

      <section className="space-y-3">
        <div>
          <h2 className="text-lg font-semibold">Anúncios da amostra</h2>
          <p className="mt-1 text-sm text-muted">
            {report.listings.length
              ? `${formatNumber(report.listings.length)} anúncios do Mercado Livre. O valor a receber usa a tarifa publicada do Clássico, não o tipo real do anúncio.${report.summary.freeShippingShare ? ` Frete grátis em ${percent(report.summary.freeShippingShare, 0)} da amostra.` : ''}`
              : 'A busca não devolveu anúncios. Conecte a conta ou tente um nome mais parecido com o que o comprador busca.'}
          </p>
        </div>
        {report.bestSellers.length === 0 && report.listings.length > 0 ? (
          <p className="text-sm text-muted">Nenhum anúncio desta consulta mostra quantos vendeu.</p>
        ) : null}
        {report.listings.length ? <ListingList listings={report.listings} /> : null}
      </section>

      {report.competitors.length ? (
        <Card className="p-5">
          <h2 className="font-semibold">Vendedores na amostra</h2>
          <ul className="mt-3 divide-y divide-border">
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
        </Card>
      ) : null}

      <div className="grid items-start gap-3 lg:grid-cols-2">
        <Card className="p-5">
          <h2 className="font-semibold">Outras oportunidades e categorias</h2>
          <p className="mt-1 text-sm text-muted">
            {category
              ? `${category.categoryName}: ${formatNumber(category.listingCount)} anúncios na categoria · ${formatNumber(report.siblings.length)} vizinhas`
              : 'Sem categoria para comparar'}
          </p>
          <div className="mt-4">
            <SiblingBars siblings={report.siblings} currentId={category?.categoryId ?? null} />
          </div>
          {report.opportunities.length === 0 ? (
            <p className="mt-4 text-sm text-muted">Informe um termo de busca e, se puder, o custo.</p>
          ) : (
            <ul className="mt-4 divide-y divide-border">
              {report.opportunities.map((item) => (
                <li key={`${item.listingId ?? 'categoria'}-${item.title}`} className="py-3 first:pt-0 last:pb-0">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="font-medium">{item.title}</span>
                    <span className="shrink-0 tabular-nums text-sm text-muted">{item.score}</span>
                  </div>
                  <p className="mt-1 text-sm leading-6 text-muted">{item.reason}</p>
                  {item.permalink ? (
                    <a className="mt-1 inline-flex items-center gap-1 text-sm font-semibold text-primary" href={item.permalink} target="_blank" rel="noreferrer">
                      Ver anúncio
                      <IconExternalLink className="size-3.5" />
                    </a>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card className="p-5">
          <h2 className="font-semibold">Tarifas e como a conta é feita</h2>
          <p className="mt-2 text-sm leading-6 text-muted">{report.profitability.notice}</p>
          <div className="mt-4 grid gap-3">
            <FeeSide side={report.profitability.classic} />
            <FeeSide side={report.profitability.premium} />
          </div>
          {report.limitation ? <p className="mt-4 text-sm leading-6 text-muted">{report.limitation}</p> : null}
          <p className="mt-3 text-xs leading-relaxed text-muted">{report.source}</p>
        </Card>
      </div>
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

function averageHint(report: MarketIntelligenceReport): string {
  if (report.summary.priceAverageBasis === 'published_sales') return 'Pesa o preço pelas vendas que o anúncio publica.';
  if (report.summary.priceAverageBasis === 'asking') return 'Média dos preços anunciados nesta amostra.';
  return 'A pesquisa não devolveu preços.';
}

function Kpi({
  label,
  value,
  hint,
  tone = 'default',
}: {
  label: string;
  value: string;
  hint: string;
  tone?: 'default' | 'success' | 'danger';
}): React.ReactNode {
  return (
    <Card className={`p-4 ${tone === 'success' ? 'bg-success-soft' : ''} ${tone === 'danger' ? 'bg-danger-soft' : ''}`}>
      <p className="text-sm text-muted">{label}</p>
      <p className={`mt-2 text-2xl font-semibold tabular-nums tracking-[-0.03em] ${tone === 'success' ? 'text-success' : ''} ${tone === 'danger' ? 'text-danger' : ''}`}>
        {value}
      </p>
      <p className="mt-2 text-xs text-muted">{hint}</p>
    </Card>
  );
}

function CompareBadge({ compared }: { compared: 'below' | 'above' | 'equal' }): React.ReactNode {
  if (compared === 'below') return <Badge tone="success">Abaixo deste anúncio</Badge>;
  if (compared === 'above') return <Badge tone="warning">Acima deste anúncio</Badge>;
  return <Badge>Igual a este anúncio</Badge>;
}

function FeeSide({ side }: { side: MarketIntelligenceReport['profitability']['classic'] }): React.ReactNode {
  if (!side) return <p className="text-sm text-muted">Informe um preço para ver a tarifa.</p>;
  return (
    <div className="rounded-xl border border-border bg-surface px-4 py-3">
      <p className="text-sm font-semibold">{side.label}</p>
      <dl className="mt-2 space-y-1 text-sm">
        <Row label="Preço" value={money(side.price)} />
        <Row label="Tarifa" value={`${money(side.feeAmount)}${side.feePercent ? ` (${percent(side.feePercent, 0)})` : ''}`} />
        <Row label="Você recebe" value={money(side.receives)} />
        <Row label="Custo" value={money(side.cost)} />
        <Row label="Lucro" value={money(side.profit)} />
        <Row label="Margem" value={percent(side.marginPercent)} />
      </dl>
      {side.belowCost ? <p className="mt-2 text-xs text-danger">O custo mais a tarifa passa do preço.</p> : null}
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
  const visible = expanded ? listings : listings.slice(0, 6);
  return (
    <div>
      <ul className="grid gap-3 md:grid-cols-2">
        {visible.map((listing) => (
          <li key={listing.id} className="rounded-2xl border border-border bg-surface p-4 shadow-card">
            <div className="flex gap-3">
              {listing.thumbnail ? (
                <ListingPreview src={listing.thumbnail} className="h-14 w-14 shrink-0 rounded-lg object-cover" />
              ) : null}
              <div className="min-w-0">
                <Badge>Mercado Livre</Badge>
                <a className="mt-1 block font-medium text-primary" href={listing.permalink} target="_blank" rel="noreferrer">
                  {listing.title}
                </a>
                <p className="mt-1 text-sm text-muted">
                  {listing.sellerName}
                  {listing.condition === 'NEW' ? ' · Novo' : listing.condition === 'USED' ? ' · Usado' : ''}
                  {listing.freeShipping ? ' · Frete grátis' : ''}
                  {listing.soldQuantity == null ? '' : ` · ${formatNumber(listing.soldQuantity)} vendas publicadas`}
                </p>
              </div>
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
              <div>
                <dt className="text-xs text-muted">Preço</dt>
                <dd className="font-semibold tabular-nums">{money(listing.price)}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted">Receberia no Clássico</dt>
                <dd className="font-semibold tabular-nums">{money(listing.receives)}</dd>
              </div>
            </dl>
            {listing.profit != null ? (
              <p className="mt-2 text-xs text-muted">
                Com o seu custo: lucro {money(listing.profit)} · margem {percent(listing.marginPercent)}
              </p>
            ) : null}
            <a className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-primary" href={listing.permalink} target="_blank" rel="noreferrer">
              Ver anúncio
              <IconExternalLink className="size-3.5" />
            </a>
          </li>
        ))}
      </ul>
      {listings.length > 6 ? (
        <button type="button" className="mt-3 text-sm font-semibold text-primary" onClick={() => setExpanded((value) => !value)}>
          {expanded ? 'Mostrar menos' : `Mostrar mais ${listings.length - 6}`}
        </button>
      ) : null}
    </div>
  );
}
