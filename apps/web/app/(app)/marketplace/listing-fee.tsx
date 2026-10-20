'use client';

import type { MarketplaceChannel, MarketplaceFeeQuote } from '@kommex/contracts';
import { useEffect, useState } from 'react';

import { apiFetch } from '@/lib/api';
import { formatCurrency } from '@/lib/format';

const quoteCache = new Map<string, MarketplaceFeeQuote>();
const inflight = new Map<string, Promise<MarketplaceFeeQuote>>();

export function reaisFromAmount(value: string): string {
  const normalized = value.trim().replace(/\s/g, '').replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(normalized)) return '';
  const amount = Number(normalized);
  if (!Number.isFinite(amount)) return '';
  return formatCurrency(Math.round(amount * 100) / 100);
}

export function reaisFromTyping(value: string): string {
  const digits = value.replace(/\D/g, '').slice(0, 11);
  if (!digits) return '';
  return formatCurrency(Number(digits) / 100);
}

export function parseReais(value: string): number | null {
  const digits = value.replace(/\D/g, '');
  if (!digits) return null;
  const amount = Number(digits) / 100;
  return Number.isFinite(amount) ? amount : null;
}

function apiPrice(value: string): string | null {
  const amount = parseReais(value);
  if (amount == null || amount <= 0) return null;
  return amount.toFixed(2);
}

type FeeRequest = {
  channel: MarketplaceChannel | null;
  price: string;
  categoryId?: string;
  listingType?: string;
  shippingMode?: string;
  logisticType?: string;
  productId?: string;
};

function feeKey(request: FeeRequest): string | null {
  if (!request.channel) return null;
  const price = apiPrice(request.price);
  if (!price) return null;
  return [
    'exact',
    request.channel,
    price,
    request.categoryId?.trim() ?? '',
    request.productId ?? '',
    request.listingType ?? '',
    request.shippingMode ?? '',
    request.logisticType ?? '',
  ].join('|');
}

function requestFee(key: string, request: FeeRequest): Promise<MarketplaceFeeQuote> {
  const existing = inflight.get(key);
  if (existing) return existing;
  const price = apiPrice(request.price);
  if (!request.channel || !price) return Promise.reject(new Error('Preço inválido.'));
  const params = new URLSearchParams({ channel: request.channel, price });
  if (request.categoryId?.trim()) params.set('categoryId', request.categoryId.trim());
  if (request.productId) params.set('productId', request.productId);
  if (request.listingType) params.set('listingType', request.listingType);
  if (request.shippingMode) params.set('shippingMode', request.shippingMode);
  if (request.logisticType) params.set('logisticType', request.logisticType);
  const promise = apiFetch<MarketplaceFeeQuote>(`marketplace/fees?${params.toString()}`)
    .then((quote) => {
      quoteCache.set(key, quote);
      inflight.delete(key);
      return quote;
    })
    .catch((error: unknown) => {
      inflight.delete(key);
      throw error;
    });
  inflight.set(key, promise);
  return promise;
}

export function warmListingFee(request: FeeRequest): void {
  const key = feeKey(request);
  if (!key || quoteCache.has(key)) return;
  void requestFee(key, request).catch(() => undefined);
}

export function ListingFee(request: FeeRequest): React.ReactNode {
  const key = feeKey(request);
  const [quote, setQuote] = useState<MarketplaceFeeQuote | null>(() => (key ? quoteCache.get(key) ?? null : null));
  const [failure, setFailure] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (!key) {
      setQuote(null);
      setFailure(null);
      setPending(false);
      return;
    }
    const cached = quoteCache.get(key);
    if (cached) {
      setQuote(cached);
      setFailure(null);
      setPending(false);
      return;
    }
    let cancelled = false;
    setPending(true);
    const timer = window.setTimeout(() => {
      void requestFee(key, request)
        .then((next) => {
          if (cancelled) return;
          setQuote(next);
          setFailure(null);
        })
        .catch(() => {
          if (!cancelled) setFailure('Não foi possível consultar a tarifa.');
        })
        .finally(() => {
          if (!cancelled) setPending(false);
        });
    }, inflight.has(key) ? 0 : 200);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [key, request.channel, request.price, request.categoryId, request.listingType, request.shippingMode, request.logisticType, request.productId]);

  if (!key) return null;
  if (failure && !quote) return <p className="text-sm text-danger">{failure}</p>;
  if (!quote) return <p className="text-sm text-muted">Consultando a tarifa...</p>;

  const listingLabel =
    request.listingType === 'gold_pro' ? 'Premium' : request.listingType === 'free' ? 'Grátis' : request.listingType === 'gold_special' ? 'Clássico' : null;
  const charges = [
    quote.price ? ['Preço do anúncio', money(quote.price)] : null,
    quote.percent && quote.percentAmount
      ? [
          quote.percentMax ? `Tarifa ${formatPercent(quote.percent)} a ${formatPercent(quote.percentMax)}` : `Tarifa ${formatPercent(quote.percent)}`,
          span(quote.percentAmount, quote.percentAmountMax),
        ]
      : null,
    quote.fixedAmount ? ['Taxa fixa', money(quote.fixedAmount)] : null,
    quote.feeAmount ? ['Total da tarifa', span(quote.feeAmount, quote.feeAmountMax)] : null,
  ].filter((row): row is [string, string] => Boolean(row));
  const sellerReceives = quote.receives ? span(quote.receives, quote.receivesMax) : null;

  return (
    <div className="space-y-4 rounded-xl border border-border bg-surface-subtle p-4 sm:col-span-2">
      <div>
        <p className="text-sm font-semibold">Tarifa deste anúncio</p>
        <p className="mt-1 text-sm leading-5 text-muted">
          {listingLabel ? `Anúncio ${listingLabel}. ` : ''}
          Do preço que o comprador vê até o valor que fica com o vendedor.
        </p>
      </div>
      {charges.length > 0 ? (
        <dl>
          {charges.map(([label, value]) => (
            <div key={label} className="flex items-baseline justify-between gap-4 border-b border-border py-2.5 last:border-b-0">
              <dt className="text-sm text-muted">{label}</dt>
              <dd className="text-sm font-semibold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {sellerReceives ? (
        <div className="rounded-lg bg-primary-soft px-4 py-3">
          <p className="text-sm font-semibold">O vendedor recebe</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{sellerReceives}</p>
          <p className="mt-1 text-sm leading-5">
            Preço do anúncio menos a tarifa. É o valor que o vendedor recebe por este item.
          </p>
        </div>
      ) : null}
      {quote.cost || quote.profit ? (
        <dl>
          {quote.cost ? (
            <div className="flex items-baseline justify-between gap-4 border-b border-border py-2.5 last:border-b-0">
              <dt className="text-sm text-muted">Custo do produto</dt>
              <dd className="text-sm font-semibold tabular-nums">{money(quote.cost)}</dd>
            </div>
          ) : null}
          {quote.profit ? (
            <div className="flex items-baseline justify-between gap-4 border-b border-border py-2.5 last:border-b-0">
              <dt className={`text-sm${quote.belowCost ? ' text-danger' : ' text-muted'}`}>
                {quote.belowCost ? 'Prejuízo neste anúncio' : 'Lucro depois da tarifa'}
              </dt>
              <dd className={`text-sm font-semibold tabular-nums${quote.belowCost ? ' text-danger' : ''}`}>
                {money(quote.belowCost ? String(Math.abs(Number(quote.profit))) : quote.profit)}
              </dd>
            </div>
          ) : null}
        </dl>
      ) : null}
      {quote.shippingSubsidy ? (
        <div className="rounded-lg border border-border px-4 py-3">
          <div className="flex items-baseline justify-between gap-4">
            <p className="text-sm text-muted">Subsídio de frete publicado</p>
            <p className="text-sm font-semibold tabular-nums">{money(quote.shippingSubsidy)}</p>
          </div>
          <p className="mt-1 text-sm leading-5 text-muted">
            Valor publicado pela Shopee para o frete. O subsídio Pix fica junto dele, separado do valor que o vendedor recebe pelo item.
          </p>
        </div>
      ) : null}
      {pending ? <p className="text-xs text-muted">Atualizando a tarifa...</p> : null}
      {quote.cost == null ? (
        <p className="text-sm leading-5 text-muted">Sem custo no cadastro, o lucro deste anúncio fica em branco.</p>
      ) : null}
      {quote.cost && quote.profit == null ? (
        <p className="text-sm leading-5 text-muted">Sem a tarifa do canal, o lucro deste anúncio fica em branco.</p>
      ) : null}
      {quote.source ? <p className="text-xs leading-5 text-muted">{quote.source}</p> : null}
      {quote.notice && !quote.shippingSubsidy ? <p className="text-xs leading-5 text-muted">{quote.notice}</p> : null}
      {quote.notice && quote.shippingSubsidy && quote.notice.startsWith('Abaixo') ? (
        <p className="text-xs leading-5 text-muted">{quote.notice}</p>
      ) : null}
    </div>
  );
}

function span(low: string, high: string | null): string {
  if (!high || high === low) return money(low);
  const [from, to] = Number(low) <= Number(high) ? [low, high] : [high, low];
  return `de ${money(from)} a ${money(to)}`;
}

function money(value: string): string {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? formatCurrency(parsed) : value;
}

function formatPercent(value: string): string {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return value;
  return `${new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 }).format(parsed)}%`;
}
