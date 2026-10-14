'use client';

import type { MarketplaceChannel, MarketplaceListingView, MarketplaceOverview, MarketplaceProductView } from '@kommex/contracts';
import { ListingForm, type ListingDraft } from './listing-form';
import Link from 'next/link';
import { useCallback, useState } from 'react';

import { Button } from '@/components/ui/button';
import { ErrorState, InlineAlert, LoadingState } from '@/components/ui/feedback';
import { Field, Input, Textarea } from '@/components/ui/fields';
import { PageHeader } from '@/components/ui/page';
import { usePermission } from '@/lib/access';
import { ApiError, apiFetch } from '@/lib/api';
import { formatCurrency, formatDate } from '@/lib/format';
import { useResource } from '@/lib/use-resource';

function listingBody(draft: ListingDraft): Omit<ListingDraft, 'productId' | 'channel'> {
  const { productId, channel, ...body } = draft;
  void productId;
  void channel;
  return body;
}

const CHANNELS: Record<MarketplaceChannel, string> = {
  MERCADO_LIVRE: 'Mercado Livre',
  SHOPEE: 'Shopee',
};

function decimalInput(value: string): number | null {
  const normalized = value.trim().replace(/\s/g, '').replace(',', '.');
  if (!normalized) return null;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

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
      setFailure(caught instanceof ApiError ? caught.message : 'Não foi possível concluir a operação.');
    } finally {
      setPending(null);
    }
  }

  async function connect(channel: MarketplaceChannel) {
    await run(`connect:${channel}`, async () => {
      const started = await apiFetch<{ url: string }>('marketplace/connect/start', {
        method: 'POST',
        body: JSON.stringify({ channel }),
      });
      window.location.assign(started.url);
    }, 'Abrindo a autorização.');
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
        description="Anuncie o mesmo produto no Mercado Livre e na Shopee. O estoque disponível do Kommex segue para os dois depois de cada venda, reserva ou recebimento."
        actions={
          <div className="flex flex-wrap gap-2">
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
      <section className="grid gap-3 lg:grid-cols-2">
        {data?.channels.map((channel) => (
          <article key={channel.channel} className="space-y-3 rounded-xl border border-border bg-surface p-4">
            <div>
              <h2 className="text-base font-semibold">{CHANNELS[channel.channel]}</h2>
              <p className="mt-1 text-sm text-muted">
                {channel.account?.active
                  ? `Conectado${channel.account.sellerName ? `: ${channel.account.sellerName}` : ''}`
                  : 'Nenhuma conta conectada'}
              </p>
              {!channel.configured ? (
                <p className="mt-2 text-sm text-muted">
                  O aplicativo ainda não está cadastrado. Configure em <Link className="text-primary" href="/marketplace/apis">APIs</Link>.
                </p>
              ) : null}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                disabled={!channel.configured || pending !== null}
                onClick={() => void connect(channel.channel)}
              >
                {channel.account?.active ? 'Reconectar' : 'Conectar'}
              </Button>
              {channel.account?.active ? (
                <Button
                  type="button"
                  variant="secondary"
                  disabled={pending !== null}
                  onClick={() =>
                    void run(
                      `disconnect:${channel.account?.id}`,
                      async () => {
                        await apiFetch(`marketplace/accounts/${channel.account?.id}/disconnect`, { method: 'POST' });
                      },
                      'Conta desconectada. Os anúncios param de receber estoque até conectar de novo.',
                    )
                  }
                >
                  Desconectar
                </Button>
              ) : null}
            </div>
          </article>
        ))}
      </section>
      <section className="rounded-xl border border-border bg-surface p-4">
        <ListingForm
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
      </section>
      <section className="space-y-3">
        {(data?.products.length ?? 0) === 0 ? (
          <p className="rounded-xl border border-border bg-surface px-4 py-3 text-sm text-muted">
            Nenhum produto com controle de estoque. Cadastre em <Link className="text-primary" href="/produtos">Produtos</Link>.
          </p>
        ) : null}
        {data?.products.map((product) => (
          <ProductCard
            key={`${product.id}:${product.price}:${product.name}:${product.grossWeight ?? ''}`}
            product={product}
            disabled={pending !== null}
            onSave={(body) =>
              run(`save:${product.id}`, async () => {
                await apiFetch(`products/${product.id}`, { method: 'PATCH', body: JSON.stringify(body) });
              }, 'Cadastro salvo. O texto e o preço de cada anúncio continuam no próprio anúncio.')
            }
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

function ProductCard({
  product,
  disabled,
  onSave,
  onListing,
  onUpdate,
}: {
  product: MarketplaceProductView;
  disabled: boolean;
  onSave: (body: { name: string; description: string | null; price: number; grossWeight: number | null }) => void;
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
      {product.listings.length === 0 ? (
        <p className="text-sm text-muted">Ainda sem anúncio.</p>
      ) : (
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
      )}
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
      <form
        className="grid gap-3 sm:grid-cols-2"
        onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          const price = decimalInput(String(form.get('price') ?? ''));
          const weightText = String(form.get('grossWeight') ?? '').trim();
          const grossWeight = weightText ? decimalInput(weightText) : null;
          if (price === null || (weightText && grossWeight === null)) return;
          onSave({
            name: String(form.get('name') ?? ''),
            description: String(form.get('description') ?? ''),
            price,
            grossWeight,
          });
        }}
      >
        <Field id={`name-${product.id}`} label="Nome" required>
          <Input id={`name-${product.id}`} name="name" required minLength={2} maxLength={160} defaultValue={product.name} />
        </Field>
        <Field id={`price-${product.id}`} label="Preço" required>
          <Input id={`price-${product.id}`} name="price" required inputMode="decimal" defaultValue={product.price} />
        </Field>
        <Field id={`weight-${product.id}`} label="Peso bruto (kg)">
          <Input id={`weight-${product.id}`} name="grossWeight" inputMode="decimal" defaultValue={product.grossWeight ?? ''} />
        </Field>
        <div className="sm:col-span-2">
          <Field id={`description-${product.id}`} label="Descrição">
            <Textarea id={`description-${product.id}`} name="description" defaultValue={product.description ?? ''} />
          </Field>
        </div>
        <div className="flex sm:col-span-2 sm:justify-end">
          <Button type="submit" variant="secondary" disabled={disabled}>
            Salvar no cadastro
          </Button>
        </div>
      </form>
    </article>
  );
}
