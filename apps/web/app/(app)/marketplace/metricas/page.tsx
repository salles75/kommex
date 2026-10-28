'use client';

import type { MarketplaceChannel, MarketplacePerformance, MarketplacePricingPreview } from '@kommex/contracts';
import { useCallback, useState } from 'react';

import { Button } from '@/components/ui/button';
import { ErrorState, InlineAlert, LoadingState } from '@/components/ui/feedback';
import { Field, Input, Select } from '@/components/ui/fields';
import { Card, PageHeader } from '@/components/ui/page';
import { usePermission } from '@/lib/access';
import { ApiError, apiFetch } from '@/lib/api';
import { formatCurrency, formatNumber } from '@/lib/format';
import { useResource } from '@/lib/use-resource';

import { ChannelLogo } from '../channel-logo';

const PERIODS = [
  { days: 1, label: 'Hoje' },
  { days: 7, label: '7 dias' },
  { days: 14, label: '14 dias' },
  { days: 30, label: '30 dias' },
] as const;

const CHANNELS: Record<MarketplaceChannel, string> = {
  MERCADO_LIVRE: 'Mercado Livre',
  SHOPEE: 'Shopee',
  AMAZON: 'Amazon',
};

export default function MarketplaceMetricsPage(): React.ReactNode {
  const access = usePermission('marketplace.manage');
  const [days, setDays] = useState<(typeof PERIODS)[number]['days']>(7);
  const loader = useCallback(
    () => apiFetch<MarketplacePerformance>(`marketplace/performance?days=${days}`),
    [days],
  );
  const { data, error, loading, reload } = useResource(loader, `marketplace/performance?days=${days}`);

  if (!access.ready || (access.allowed && loading && !data)) return <LoadingState />;
  if (!access.allowed) return <ErrorState message="Sua função não administra os marketplaces." />;
  if (error && !data) return <ErrorState message={error} onRetry={reload} />;
  if (!data) return <LoadingState />;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Métricas da operação"
        description="Vendas que já entraram no Kommex, custo do cadastro e tarifa da tabela publicada. Sem reputação, anúncio pago ou posição de busca inventados."
        actions={
          <div className="flex flex-wrap gap-2">
            {PERIODS.map((period) => (
              <Button
                key={period.days}
                type="button"
                variant={days === period.days ? 'primary' : 'secondary'}
                onClick={() => setDays(period.days)}
              >
                {period.label}
              </Button>
            ))}
          </div>
        }
      />

      <div className="grid gap-3 lg:grid-cols-4">
        <Card className="bg-primary-soft p-5 lg:col-span-2">
          <p className="text-sm font-medium text-muted">Faturamento</p>
          <p className="mt-2 text-3xl font-semibold tracking-[-0.04em]">{money(data.revenue)}</p>
          <p className="mt-2 text-sm text-muted">
            {data.revenueChangePercent == null
              ? 'O período anterior não teve venda para comparar.'
              : `${signed(data.revenueChangePercent)} em relação ao período anterior (${money(data.previousRevenue)}).`}
          </p>
        </Card>
        <Stat label="Pedidos" value={formatNumber(data.orders)} hint={`Ticket médio ${data.averageTicket == null ? '—' : money(data.averageTicket)}`} />
        <Stat label="Itens vendidos" value={formatNumber(Number(data.units))} hint={`${data.listingsActive} anúncios ativos · ${data.productsListed} produtos`} />
        <Stat
          label="Custo da mercadoria"
          value={data.cost == null ? 'Incompleto' : money(data.cost)}
          hint={data.costMissingLines > 0 ? `${data.costMissingLines} linha(s) sem custo no cadastro.` : 'Custo do cadastro de produto.'}
        />
        <Stat
          label="Tarifa estimada"
          value={data.estimatedFees == null ? 'Incompleta' : money(data.estimatedFees)}
          hint={data.feesComplete ? 'Tabela publicada, no total do pedido.' : 'Há pedido da Amazon, sem tarifa nesta conta.'}
        />
        <Card className="bg-success-soft p-5 lg:col-span-2">
          <p className="text-sm font-medium text-muted">Margem de contribuição</p>
          <p className="mt-2 text-3xl font-semibold tracking-[-0.04em]">
            {data.contribution == null ? 'Ainda não fecha' : money(data.contribution)}
          </p>
          <p className="mt-2 text-sm text-muted">Faturamento menos custo e tarifa estimada, quando os dois estão completos.</p>
        </Card>
      </div>

      <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <Card className="p-5">
          <h2 className="text-lg font-semibold">Anúncios sem venda no período</h2>
          <p className="mt-1 text-sm text-muted">
            {data.quietListings.length === 0
              ? 'Todo anúncio ativo vendeu neste período, ou ainda não há anúncio ativo.'
              : `${data.quietListings.length} anúncio(s) ativo(s) sem item vendido nesta janela.`}
          </p>
          {data.quietListings.length > 0 ? (
            <ul className="mt-4 divide-y">
              {data.quietListings.map((listing) => (
                <li key={listing.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{listing.title || listing.sku}</p>
                    <p className="text-xs text-muted">
                      {CHANNELS[listing.channel]} · {listing.sku}
                    </p>
                  </div>
                  <ChannelLogo channel={listing.channel} compact />
                </li>
              ))}
            </ul>
          ) : null}
        </Card>
        <Pricer />
      </div>
      <p className="text-xs leading-relaxed text-muted">{data.notice}</p>
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint: string }): React.ReactNode {
  return (
    <Card className="p-5">
      <p className="text-sm font-medium text-muted">{label}</p>
      <p className="mt-2 text-2xl font-semibold tracking-[-0.03em]">{value}</p>
      <p className="mt-2 text-xs text-muted">{hint}</p>
    </Card>
  );
}

function Pricer(): React.ReactNode {
  const [channel, setChannel] = useState<MarketplaceChannel>('MERCADO_LIVRE');
  const [price, setPrice] = useState('');
  const [cost, setCost] = useState('');
  const [taxPercent, setTaxPercent] = useState('');
  const [listingType, setListingType] = useState<'gold_special' | 'gold_pro' | 'free'>('gold_special');
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [result, setResult] = useState<MarketplacePricingPreview | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    setFailure(null);
    try {
      const preview = await apiFetch<MarketplacePricingPreview>(
        'marketplace/pricing-preview',
        {
          method: 'POST',
          body: JSON.stringify({
            channel,
            price,
            cost,
            taxPercent: taxPercent.trim() === '' ? '0' : taxPercent,
            ...(channel === 'MERCADO_LIVRE' ? { listingType } : {}),
          }),
        },
        { skipInvalidate: true },
      );
      setResult(preview);
    } catch (caught) {
      setResult(null);
      setFailure(caught instanceof ApiError ? caught.message : 'Não foi possível simular.');
    } finally {
      setPending(false);
    }
  }

  return (
    <Card className="p-5">
      <h2 className="text-lg font-semibold">Precificador</h2>
      <p className="mt-1 text-sm text-muted">Preço, custo e alíquota. A tarifa sai da tabela publicada, no servidor.</p>
      <form className="mt-4 space-y-3" onSubmit={(event) => void submit(event)}>
        <Field id="pricer-channel" label="Canal" required>
          <Select id="pricer-channel" value={channel} onChange={(event) => setChannel(event.target.value as MarketplaceChannel)}>
            <option value="MERCADO_LIVRE">Mercado Livre</option>
            <option value="SHOPEE">Shopee</option>
            <option value="AMAZON">Amazon</option>
          </Select>
        </Field>
        {channel === 'MERCADO_LIVRE' ? (
          <Field id="pricer-type" label="Tipo de anúncio" required>
            <Select
              id="pricer-type"
              value={listingType}
              onChange={(event) => setListingType(event.target.value as typeof listingType)}
            >
              <option value="gold_special">Clássico</option>
              <option value="gold_pro">Premium</option>
              <option value="free">Grátis</option>
            </Select>
          </Field>
        ) : null}
        <Field id="pricer-price" label="Preço de venda" required>
          <Input id="pricer-price" inputMode="decimal" value={price} onChange={(event) => setPrice(event.target.value)} required />
        </Field>
        <Field id="pricer-cost" label="Custo do produto" required>
          <Input id="pricer-cost" inputMode="decimal" value={cost} onChange={(event) => setCost(event.target.value)} required />
        </Field>
        <Field id="pricer-tax" label="Alíquota de imposto (%)" hint="Opcional. A venda importada não traz esse número.">
          <Input id="pricer-tax" inputMode="decimal" value={taxPercent} onChange={(event) => setTaxPercent(event.target.value)} />
        </Field>
        {failure ? <InlineAlert>{failure}</InlineAlert> : null}
        <Button type="submit" disabled={pending}>
          {pending ? 'Calculando...' : 'Simular'}
        </Button>
      </form>
      {result ? (
        <dl className="mt-4 space-y-2 text-sm">
          <Row label="Imposto" value={money(result.taxAmount)} />
          <Row label="Tarifa" value={result.feeAmount == null ? 'Não estimada' : money(result.feeAmount)} />
          <Row label={result.beforeFee ? 'Lucro antes da tarifa' : 'Lucro'} value={money(result.profit)} />
          <Row label="Margem" value={`${result.marginPercent.replace('.', ',')}%`} />
          <p className="pt-1 text-xs leading-relaxed text-muted">{result.notice}</p>
        </dl>
      ) : null}
    </Card>
  );
}

function Row({ label, value }: { label: string; value: string }): React.ReactNode {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-muted">{label}</dt>
      <dd className="font-semibold">{value}</dd>
    </div>
  );
}

function money(value: string): string {
  return formatCurrency(Number(value));
}

function signed(value: string): string {
  const amount = Number(value);
  const text = `${Math.abs(amount).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
  if (amount > 0) return `+${text}`;
  if (amount < 0) return `-${text}`;
  return text;
}
