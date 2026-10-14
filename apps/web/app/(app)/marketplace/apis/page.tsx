'use client';

import type { MarketplaceAppView, MarketplaceChannel } from '@kommex/contracts';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import { ErrorState, InlineAlert, LoadingState } from '@/components/ui/feedback';
import { Field, Input } from '@/components/ui/fields';
import { PageHeader } from '@/components/ui/page';
import { usePermission } from '@/lib/access';
import { ApiError, apiFetch } from '@/lib/api';
import { useResource } from '@/lib/use-resource';

const CHANNELS: Record<MarketplaceChannel, { title: string; idLabel: string; secretLabel: string; help: string }> = {
  MERCADO_LIVRE: {
    title: 'Mercado Livre',
    idLabel: 'App ID',
    secretLabel: 'Secret key',
    help: 'Crie o aplicativo em developers.mercadolivre.com.br. Cole aqui o App ID e a Secret key, e cadastre o endereço de retorno no aplicativo.',
  },
  SHOPEE: {
    title: 'Shopee',
    idLabel: 'Partner ID',
    secretLabel: 'Partner Key',
    help: 'Crie o aplicativo no Open Platform da Shopee. O Partner ID é numérico. O endereço de retorno precisa ser o mesmo cadastrado lá.',
  },
};

export default function MarketplaceApisPage(): React.ReactNode {
  const access = usePermission('marketplace.manage');
  const loader = useCallback(() => apiFetch<MarketplaceAppView[]>('marketplace/apps'), []);
  const { data, error, loading, reload } = useResource(loader, 'marketplace/apps');
  const [suggested, setSuggested] = useState('');
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);
  const [savedChannel, setSavedChannel] = useState<MarketplaceChannel | null>(null);

  useEffect(() => {
    setSuggested(`${window.location.origin}/marketplace/callback`);
  }, []);

  if (!access.ready || (access.allowed && loading && !data)) return <LoadingState />;
  if (!access.allowed) return <ErrorState message="Sua função não administra os marketplaces." />;
  if (error && !data) return <ErrorState message={error} onRetry={reload} />;
  const apps = Array.isArray(data) ? data : [];

  async function copyRedirect() {
    if (!suggested) return;
    setCopyError(null);
    try {
      await navigator.clipboard.writeText(suggested);
      setCopied(true);
    } catch {
      setCopied(false);
      setCopyError('Não foi possível copiar automaticamente. Selecione o endereço e copie.');
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="APIs dos marketplaces"
        description="Cadastre o aplicativo do Mercado Livre e da Shopee por aqui. A chave fica na empresa e não volta para a tela."
        actions={
          <Button type="button" variant="secondary" asChild>
            <Link href="/marketplace">Voltar aos anúncios</Link>
          </Button>
        }
      />
      <section className="space-y-3 rounded-xl border border-border bg-surface p-4">
        <h2 className="text-base font-semibold">Endereço de retorno</h2>
        <p className="text-sm text-muted">
          Este endereço não abre uma configuração. Ele é o retorno da autorização. Copie e cole no aplicativo do marketplace, no campo de redirect.
          Se a loja abrir o Kommex por outro endereço, edite o campo de cada canal para o mesmo valor cadastrado lá. O caminho precisa ser /marketplace/callback.
        </p>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input readOnly aria-label="Endereço de retorno sugerido" value={suggested} />
          <Button type="button" variant="secondary" disabled={!suggested} onClick={() => void copyRedirect()}>
            {copied ? 'Copiado' : 'Copiar'}
          </Button>
        </div>
        {copyError ? <p className="text-sm text-danger">{copyError}</p> : null}
      </section>
      <div className="grid gap-3 xl:grid-cols-2">
        {apps.map((app) => (
          <AppCard
            key={app.channel}
            app={app}
            suggested={suggested}
            saved={savedChannel === app.channel}
            onSaved={() => {
              setSavedChannel(app.channel);
              reload();
            }}
          />
        ))}
      </div>
    </div>
  );
}

function AppCard({
  app,
  suggested,
  saved,
  onSaved,
}: {
  app: MarketplaceAppView;
  suggested: string;
  saved: boolean;
  onSaved: () => void;
}): React.ReactNode {
  const copy = CHANNELS[app.channel];
  const [clientId, setClientId] = useState(app.clientId ?? '');
  const [clientSecret, setClientSecret] = useState('');
  const [redirectUri, setRedirectUri] = useState(app.redirectUri ?? suggested);
  const [apiHost, setApiHost] = useState(app.apiHost ?? '');
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    setClientId(app.clientId ?? '');
    setRedirectUri(app.redirectUri ?? suggested);
    setApiHost(app.apiHost ?? '');
  }, [app.apiHost, app.clientId, app.redirectUri, suggested]);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setFailure(null);
    try {
      const redirect = redirectUri.trim();
      const path = new URL(redirect).pathname;
      if (path !== '/marketplace/callback') {
        setFailure('O endereço de retorno precisa terminar em /marketplace/callback.');
        return;
      }
      await apiFetch('marketplace/apps', {
        method: 'PUT',
        body: JSON.stringify({
          channel: app.channel,
          clientId: clientId.trim(),
          clientSecret: clientSecret.trim() || undefined,
          redirectUri: redirect,
          apiHost: app.channel === 'SHOPEE' && apiHost.trim() ? apiHost.trim() : undefined,
        }),
      });
      setClientSecret('');
      onSaved();
    } catch (error) {
      if (error instanceof ApiError) setFailure(error.message);
      else if (error instanceof TypeError) setFailure('Informe um endereço de retorno válido.');
      else setFailure('Não foi possível salvar o aplicativo.');
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="space-y-3 rounded-xl border border-border bg-surface p-4" onSubmit={(event) => void save(event)}>
      <div>
        <h2 className="text-base font-semibold">{copy.title}</h2>
        <p className="mt-1 text-sm text-muted">{copy.help}</p>
      </div>
      {failure ? <InlineAlert>{failure}</InlineAlert> : null}
      {saved ? <InlineAlert tone="success">Aplicativo salvo. Agora a conta pode ser conectada em Anúncios.</InlineAlert> : null}
      <Field id={`${app.channel}-id`} label={copy.idLabel} required>
        <Input id={`${app.channel}-id`} value={clientId} required maxLength={200} onChange={(event) => setClientId(event.target.value)} />
      </Field>
      <Field
        id={`${app.channel}-secret`}
        label={copy.secretLabel}
        required={!app.secretSet}
        hint={app.secretSet ? 'Uma chave já está salva. Deixe em branco para mantê-la.' : 'A chave é gravada cifrada e não aparece de novo.'}
      >
        <Input
          id={`${app.channel}-secret`}
          type="password"
          autoComplete="new-password"
          value={clientSecret}
          required={!app.secretSet}
          maxLength={500}
          onChange={(event) => setClientSecret(event.target.value)}
        />
      </Field>
      <Field id={`${app.channel}-redirect`} label="Endereço de retorno" required>
        <Input
          id={`${app.channel}-redirect`}
          value={redirectUri}
          required
          maxLength={300}
          onChange={(event) => setRedirectUri(event.target.value)}
        />
      </Field>
      {app.channel === 'SHOPEE' ? (
        <Field id="shopee-host" label="Host da API" hint="Deixe em branco para usar https://partner.shopeemobile.com.">
          <Input
            id="shopee-host"
            value={apiHost}
            placeholder="https://partner.shopeemobile.com"
            onChange={(event) => setApiHost(event.target.value)}
          />
        </Field>
      ) : null}
      <div className="flex justify-end">
        <Button type="submit" disabled={pending}>
          {pending ? 'Salvando...' : 'Salvar aplicativo'}
        </Button>
      </div>
    </form>
  );
}
