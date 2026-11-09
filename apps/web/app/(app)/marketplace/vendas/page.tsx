'use client';

import type { MarketplaceChannel } from '@kommex/contracts';
import Link from 'next/link';
import { useCallback, useState } from 'react';

import { Button } from '@/components/ui/button';
import { ErrorState, InlineAlert, LoadingState } from '@/components/ui/feedback';
import { PageHeader } from '@/components/ui/page';
import { usePermission } from '@/lib/access';
import { ApiError, apiFetch } from '@/lib/api';
import { formatCurrency, formatDate } from '@/lib/format';
import { useResource } from '@/lib/use-resource';

import { ChannelLogo } from '../channel-logo';
import { describeFailure } from '@/lib/failure';

const CHANNELS: Record<MarketplaceChannel, string> = {
  MERCADO_LIVRE: 'Mercado Livre',
  SHOPEE: 'Shopee',
  AMAZON: 'Amazon',
};

interface MarketplaceSale {
  id: string;
  channel: MarketplaceChannel;
  externalOrderId: string;
  salesOrderId: string;
  salesOrderNumber: string | null;
  total: string | null;
  status: string | null;
  createdAt: string;
}

const STATUS: Record<string, string> = {
  DRAFT: 'Rascunho',
  CONFIRMED: 'Confirmado',
  RESERVED: 'Reservado',
  PICKING: 'Em separação',
  SHIPPED: 'Enviado',
  CANCELED: 'Cancelado',
};

export default function MarketplaceSalesPage(): React.ReactNode {
  const access = usePermission('marketplace.manage');
  const loader = useCallback(() => apiFetch<MarketplaceSale[]>('marketplace/orders'), []);
  const { data, error, loading, reload } = useResource(loader, 'marketplace/orders');
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function sync() {
    setPending(true);
    setFailure(null);
    setNotice(null);
    try {
      const result = await apiFetch<{ imported: number; notices: string[] }>('marketplace/orders/sync', { method: 'POST' });
      const extra = result.notices.length > 0 ? ` ${result.notices[0]}` : '';
      setNotice(`${result.imported} venda(s) nova(s).${extra}`);
      reload();
    } catch (caught) {
      setFailure(describeFailure(caught, 'Não foi possível buscar as vendas.'));
    } finally {
      setPending(false);
    }
  }

  if (!access.ready || (access.allowed && loading && !data)) return <LoadingState />;
  if (!access.allowed) return <ErrorState message="Sua função não administra os marketplaces." />;
  if (error && !data) return <ErrorState message={error} onRetry={reload} />;
  const sales = Array.isArray(data) ? data : [];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Vendas do marketplace"
        description="Pedidos pagos no Mercado Livre, na Shopee e na Amazon entram aqui como venda do Kommex, pelo SKU do produto."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={pending} onClick={() => void sync()}>
              {pending ? 'Buscando...' : 'Buscar vendas'}
            </Button>
            <Button type="button" variant="secondary" asChild>
              <Link href="/marketplace">Anúncios</Link>
            </Button>
          </div>
        }
      />
      {failure ? <InlineAlert>{failure}</InlineAlert> : null}
      {notice ? <InlineAlert tone="success">{notice}</InlineAlert> : null}
      {sales.length === 0 ? (
        <p className="rounded-xl border border-border bg-surface px-4 py-3 text-sm text-muted">
          Nenhuma venda importada. Conecte as lojas e use Buscar vendas. O Kommex também consulta sozinho a cada três minutos.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-surface">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="border-b border-border text-muted">
              <tr>
                <th className="px-4 py-3 font-medium">Canal</th>
                <th className="px-4 py-3 font-medium">Pedido</th>
                <th className="px-4 py-3 font-medium">Venda no Kommex</th>
                <th className="px-4 py-3 font-medium">Total</th>
                <th className="px-4 py-3 font-medium">Situação</th>
                <th className="px-4 py-3 font-medium">Quando</th>
              </tr>
            </thead>
            <tbody>
              {sales.map((sale) => (
                <tr key={sale.id} className="border-b border-border last:border-0">
                  <td className="px-4 py-3">
                    <span className="flex items-center gap-2">
                      <span className="w-16">
                        <ChannelLogo channel={sale.channel} compact />
                      </span>
                      {CHANNELS[sale.channel]}
                    </span>
                  </td>
                  <td className="px-4 py-3 font-medium">{sale.externalOrderId}</td>
                  <td className="px-4 py-3">
                    <Link className="text-primary" href="/vendas">
                      {sale.salesOrderNumber ?? 'Ver vendas'}
                    </Link>
                  </td>
                  <td className="px-4 py-3">{sale.total == null ? '—' : formatCurrency(Number(sale.total))}</td>
                  <td className="px-4 py-3">{sale.status ? (STATUS[sale.status] ?? sale.status) : '—'}</td>
                  <td className="px-4 py-3">{formatDate(sale.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
