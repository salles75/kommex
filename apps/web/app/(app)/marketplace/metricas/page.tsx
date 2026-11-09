'use client';

import type { MarketplaceChannel, MarketplacePerformance, MarketplacePricingPreview } from '@kommex/contracts';
import {
  IconCash,
  IconChartBar,
  IconPackage,
  IconPercentage,
  IconReceipt,
  IconShoppingCart,
} from '@tabler/icons-react';
import { useCallback, useState } from 'react';

import { Button } from '@/components/ui/button';
import { ErrorState, InlineAlert, LoadingState } from '@/components/ui/feedback';
import { Field, Input, Select } from '@/components/ui/fields';
import { Card, PageHeader } from '@/components/ui/page';
import { usePermission } from '@/lib/access';
import { ApiError, apiFetch } from '@/lib/api';
import { formatCurrency, formatNumber } from '@/lib/format';
import { cn } from '@/lib/styles';
import { useResource } from '@/lib/use-resource';

import { ChannelLogo } from '../channel-logo';
import { describeFailure } from '@/lib/failure';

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
          <div className="inline-flex flex-wrap rounded-full border border-border bg-surface p-1">
            {PERIODS.map((period) => (
              <button
                key={period.days}
                type="button"
                className={cn(
                  'min-h-9 rounded-full px-3 text-sm font-semibold',
                  days === period.days ? 'bg-primary text-on-primary' : 'text-muted hover:text-foreground',
                )}
                onClick={() => setDays(period.days)}
              >
                {period.label}
              </button>
            ))}
          </div>
        }
      />

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <Metric
          icon={IconCash}
          label="Faturamento"
          value={money(data.revenue)}
          hint={
            data.revenueChangePercent == null
              ? 'O período anterior não teve venda para comparar.'
              : `${signed(data.revenueChangePercent)} em relação ao período anterior (${money(data.previousRevenue)}).`
          }
        />
        <Card className="p-4">
          <div className="flex items-center gap-2 text-sm text-muted">
            <span className="grid size-8 place-items-center rounded-lg bg-primary-soft text-primary">
              <IconShoppingCart className="size-4" />
            </span>
            Pedidos e ticket médio
          </div>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <div>
              <p className="text-xs text-muted">Pedidos</p>
              <p className="text-2xl font-semibold tracking-[-0.03em]">{formatNumber(data.orders)}</p>
            </div>
            <div>
              <p className="text-xs text-muted">Ticket médio</p>
              <p className="text-2xl font-semibold tracking-[-0.03em]">
                {data.averageTicket == null ? '—' : money(data.averageTicket)}
              </p>
            </div>
          </div>
        </Card>
        <Metric
          icon={IconPackage}
          label="Itens vendidos"
          value={formatNumber(Number(data.units))}
          hint={`${data.listingsActive} anúncios ativos · ${data.productsListed} produtos`}
        />
        <Metric
          icon={IconReceipt}
          label="Custo da mercadoria"
          value={data.cost == null ? 'Incompleto' : money(data.cost)}
          hint={
            data.costMissingLines > 0
              ? `${data.costMissingLines} linha(s) sem custo no cadastro.`
              : 'Custo do cadastro de produto.'
          }
        />
        <Metric
          icon={IconPercentage}
          label="Tarifa estimada"
          value={data.estimatedFees == null ? 'Incompleta' : money(data.estimatedFees)}
          hint={
            data.feesComplete
              ? 'Tabela publicada, no total do pedido.'
              : 'Há pedido da Amazon, sem tarifa nesta conta.'
          }
        />
        <Metric
          icon={IconChartBar}
          label="Margem de contribuição"
          value={data.contribution == null ? 'Ainda não fecha' : money(data.contribution)}
          hint="Faturamento menos custo e tarifa estimada, quando os dois estão completos."
          tone="success"
        />
      </section>

      <div className="grid items-start gap-3 lg:grid-cols-2">
        <Card className="p-5">
          <h2 className="text-lg font-semibold">Anúncios sem venda no período</h2>
          <p className="mt-1 text-sm text-muted">
            {data.quietListings.length === 0
              ? 'Todo anúncio ativo vendeu neste período, ou ainda não há anúncio ativo.'
              : `${data.quietListings.length} anúncio(s) ativo(s) sem item vendido nesta janela.`}
          </p>
          {data.quietListings.length > 0 ? (
            <ul className="mt-4 max-h-96 space-y-2 overflow-y-auto pr-1">
              {data.quietListings.map((listing) => (
                <li
                  key={listing.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-border px-3 py-2.5"
                >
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

function Metric({
  icon: Icon,
  label,
  value,
  hint,
  tone = 'default',
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
  hint: string;
  tone?: 'default' | 'success';
}): React.ReactNode {
  const success = tone === 'success';
  return (
    <Card className={cn('p-4', success && 'bg-success-soft')}>
      <div className="flex items-center gap-2 text-sm text-muted">
        <span
          className={cn(
            'grid size-8 place-items-center rounded-lg',
            success ? 'bg-surface text-success' : 'bg-primary-soft text-primary',
          )}
        >
          <Icon className="size-4" />
        </span>
        {label}
      </div>
      <p className={cn('mt-3 text-2xl font-semibold tracking-[-0.03em]', success && value !== 'Ainda não fecha' && 'text-success')}>
        {value}
      </p>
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
      setFailure(describeFailure(caught, 'Não foi possível simular.'));
    } finally {
      setPending(false);
    }
  }

  return (
    <Card className="border-primary/30 bg-primary-soft p-5">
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
        <Button type="submit" className="w-full" disabled={pending}>
          {pending ? 'Calculando...' : 'Simular'}
        </Button>
      </form>
      {result ? (
        <dl className="mt-4 space-y-2 rounded-xl border border-border bg-surface p-3 text-sm">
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
