'use client';

import type { MarketplaceChannel, MarketplaceListingView, MarketplaceOverview, MarketplaceProductView } from '@kommex/contracts';
import { ListingForm, type ListingDraft } from './listing-form';
import { ListingWizard } from './listing-wizard';
import Link from 'next/link';
import { useCallback, useState } from 'react';

import { Button } from '@/components/ui/button';
import { ErrorState, InlineAlert, LoadingState } from '@/components/ui/feedback';
import { PageHeader } from '@/components/ui/page';
import { usePermission } from '@/lib/access';
import { ApiError, apiFetch } from '@/lib/api';
import { formatCurrency, formatDate } from '@/lib/format';
import { useResource } from '@/lib/use-resource';
import { describeFailure } from '@/lib/failure';

function listingBody(draft: ListingDraft): Omit<ListingDraft, 'productId' | 'channel'> {
  const { productId, channel, ...body } = draft;
  void productId;
  void channel;
  return body;
}

const CHANNELS: Record<MarketplaceChannel, string> = {
  MERCADO_LIVRE: 'Mercado Livre',
  SHOPEE: 'Shopee',
  AMAZON: 'Amazon',
};

export default function MarketplacePage(): React.ReactNode {
  const access = usePermission('marketplace.manage');
  const loader = useCallback(() => apiFetch<MarketplaceOverview>('marketplace'), []);
  const { data, error, loading, reload } = useResource(loader, 'marketplace');
  const [failure, setFailure] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);

  async function run(key: string, action: () => Promise<void>, success: string) {
    setPending(key);
    setFailure(null);
    setSaved(null);
    try {
      await action();
      setSaved(success);
      reload();
    } catch (caught) {
      setFailure(describeFailure(caught, 'Não foi possível concluir a operação.'));
    } finally {
      setPending(null);
    }
  }

  if (!access.ready || (access.allowed && loading && !data)) return <LoadingState />;
  if (!access.allowed) {
    return <ErrorState message="Sua função não administra os marketplaces." />;
  }
  if (error && !data) return <ErrorState message={error} onRetry={reload} />;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Marketplace"
        description="Anuncie o mesmo produto no Mercado Livre, na Shopee e na Amazon. O estoque disponível do Kommex segue para os canais conectados depois de cada venda, reserva ou recebimento."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" asChild>
              <Link href="/marketplace/vendas">Vendas do marketplace</Link>
            </Button>
            <Button type="button" variant="secondary" asChild>
              <Link href="/marketplace/inteligencia">Inteligência de mercado</Link>
            </Button>
            <Button type="button" variant="secondary" asChild>
              <Link href="/marketplace/apis">Configurar APIs</Link>
            </Button>
            <Button type="button" variant="secondary" onClick={() => reload()}>
              Atualizar
            </Button>
          </div>
        }
      />
      {failure ? <InlineAlert>{failure}</InlineAlert> : null}
      {saved ? <InlineAlert tone="success">{saved}</InlineAlert> : null}
      <ListingWizard
        products={data?.products ?? []}
        disabled={pending !== null}
        onSubmit={(draft) =>
          void run(
            'publish',
            async () => {
              await apiFetch('marketplace/listings', { method: 'POST', body: JSON.stringify(draft) });
            },
            'Anúncio enviado.',
          )
        }
      />
      <section className="space-y-3">
        <h2 className="text-base font-semibold">Anúncios</h2>
        {(data?.products ?? []).every((product) => product.listings.length === 0) ? (
          <p className="rounded-xl border border-border bg-surface px-4 py-3 text-sm text-muted">
            Nenhum anúncio ainda. Busque um produto do estoque nas etapas acima.
          </p>
        ) : null}
        {(data?.products ?? [])
          .filter((product) => product.listings.length > 0)
          .map((product) => (
            <AnnouncementCard
              key={product.id}
              product={product}
              disabled={pending !== null}
              onUpdate={(listing, draft) =>
                run(`update:${listing.id}`, async () => {
                  const body = listingBody(draft);
                  await apiFetch(`marketplace/listings/${listing.id}`, { method: 'PUT', body: JSON.stringify(body) });
                }, 'Anúncio atualizado.')
              }
              onListing={(listingId, action) =>
                run(`${action}:${listingId}`, async () => {
                  await apiFetch(`marketplace/listings/${listingId}/${action}`, { method: 'POST' });
                }, action === 'pause' ? 'Anúncio pausado.' : action === 'activate' ? 'Anúncio ativado.' : 'Anúncio atualizado.')
              }
            />
          ))}
      </section>
    </div>
  );
}

function AnnouncementCard({
  product,
  disabled,
  onListing,
  onUpdate,
}: {
  product: MarketplaceProductView;
  disabled: boolean;
  onListing: (listingId: string, action: 'sync' | 'pause' | 'activate') => void;
  onUpdate: (listing: MarketplaceListingView, draft: ListingDraft) => void;
}): React.ReactNode {
  const [editingId, setEditingId] = useState<string | null>(null);
  return (
    <article className="space-y-3 rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold">{product.name}</h2>
          <p className="text-sm text-muted">
            {product.sku} · {formatCurrency(Number(product.price))} · {product.availableQuantity} un. disponíveis
          </p>
        </div>
      </div>
      <ul className="space-y-2">
          {product.listings.map((listing) => (
            <li key={listing.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-subtle px-3 py-2 text-sm">
              <div>
                <p className="font-medium">
                  {CHANNELS[listing.channel]} · {listing.status === 'ACTIVE' ? 'Ativo' : 'Pausado'} · {listing.externalId}
                </p>
                <p className="text-muted">
                  {listing.syncedAt ? `Sincronizado ${formatDate(listing.syncedAt)}` : 'Ainda sem sincronização'}
                </p>
                {listing.lastError ? <p className="text-danger">{listing.lastError}</p> : null}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="secondary" disabled={disabled} onClick={() => setEditingId(editingId === listing.id ? null : listing.id)}>
                  {editingId === listing.id ? 'Fechar edição' : 'Editar anúncio'}
                </Button>
                <Button type="button" variant="secondary" disabled={disabled} onClick={() => onListing(listing.id, 'sync')}>
                  Enviar agora
                </Button>
                {listing.status === 'ACTIVE' ? (
                  <Button type="button" variant="secondary" disabled={disabled} onClick={() => onListing(listing.id, 'pause')}>
                    Pausar
                  </Button>
                ) : (
                  <Button type="button" variant="secondary" disabled={disabled} onClick={() => onListing(listing.id, 'activate')}>
                    Ativar
                  </Button>
                )}
              </div>
            </li>
          ))}
      </ul>
      {product.listings
        .filter((listing) => listing.id === editingId)
        .map((listing) => (
          <ListingForm
            key={listing.id}
            products={[product]}
            product={product}
            listing={listing}
            disabled={disabled}
            onSubmit={(draft) => onUpdate(listing, draft)}
          />
        ))}
    </article>
  );
}
