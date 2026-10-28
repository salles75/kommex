'use client';

import type { MarketplaceAppView, MarketplaceChannel, MarketplaceOverview } from '@kommex/contracts';
import Link from 'next/link';
import { useCallback, useState, useSyncExternalStore } from 'react';

import { Button } from '@/components/ui/button';
import { ErrorState, InlineAlert, LoadingState } from '@/components/ui/feedback';
import { Field, FieldHelp, Input } from '@/components/ui/fields';
import { PageHeader } from '@/components/ui/page';
import { usePermission } from '@/lib/access';
import { ApiError, apiFetch } from '@/lib/api';
import { useResource } from '@/lib/use-resource';

import { ChannelLogo } from '../channel-logo';

const CHANNELS: Record<
  MarketplaceChannel,
  { title: string; idLabel: string; secretLabel: string; help: string; idInfo: string; secretInfo: string; redirectInfo: string }
> = {
  MERCADO_LIVRE: {
    title: 'Mercado Livre',
    idLabel: 'App ID',
    secretLabel: 'Secret key',
    help: 'Copie o número e a senha do aplicativo criado no site do Mercado Livre.',
    idInfo:
      'É o número do aplicativo no Mercado Livre. Abra developers.mercadolivre.com.br, entre com a conta da loja, crie um aplicativo e copie o App ID que aparece na página dele. Cole esse número aqui.',
    secretInfo:
      'É a senha desse aplicativo, na mesma página do App ID. Copie e cole aqui. Depois de salvar, o Kommex guarda a senha e não mostra de novo. Se ela não mudou no Mercado Livre, deixe em branco. Se você gerou uma senha nova lá, cole a nova.',
    redirectInfo:
      'Serve para o Mercado Livre devolver você ao Kommex depois que a loja for autorizada. Tem que ser igualzinho ao endereço cadastrado no aplicativo de lá. O final precisa ser /marketplace/callback. Enquanto o Kommex abre neste computador, use o endereço sugerido no topo. Só altere quando a loja passar a abrir o Kommex por outro endereço, como o site da empresa, e cadastre o mesmo texto nos dois lugares.',
  },
  SHOPEE: {
    title: 'Shopee',
    idLabel: 'Partner ID',
    secretLabel: 'Partner Key',
    help: 'Copie o número e a senha do aplicativo criado no Open Platform da Shopee.',
    idInfo:
      'É o número do aplicativo na Shopee. No Open Platform da Shopee, entre com a conta da loja, abra o aplicativo e copie o Partner ID. Esse número só tem dígitos, sem letras.',
    secretInfo:
      'É a senha desse aplicativo, na mesma página do Partner ID. Cole aqui. Depois de salvar, o Kommex guarda a senha e não mostra de novo. Deixe em branco se a senha na Shopee não mudou. Se a Shopee gerou uma senha nova, cole a nova.',
    redirectInfo:
      'Serve para a Shopee devolver você ao Kommex depois que a loja for autorizada. Tem que ser igualzinho ao endereço cadastrado no aplicativo da Shopee. O final precisa ser /marketplace/callback. Enquanto o Kommex abre neste computador, use o endereço sugerido no topo. Só altere quando a loja passar a abrir o Kommex por outro endereço, como o site da empresa, e cadastre o mesmo texto nos dois lugares.',
  },
  AMAZON: {
    title: 'Amazon',
    idLabel: 'ID do cliente LWA',
    secretLabel: 'Segredo do cliente LWA',
    help: 'Copie o ID e o segredo do Login with Amazon, e o ID do aplicativo do Seller Central.',
    idInfo:
      'É o Client ID do Login with Amazon, na página do aplicativo de desenvolvedor. Começa com amzn1.application-oa2-client.',
    secretInfo:
      'É o Client Secret do Login with Amazon, na mesma página. Depois de salvar, o Kommex guarda o segredo e não mostra de novo. Deixe em branco se ele não mudou.',
    redirectInfo:
      'Serve para a Amazon devolver você ao Kommex depois que a loja for autorizada. Cadastre o mesmo endereço no aplicativo do Seller Central. O final precisa ser /marketplace/callback.',
  },
};

function suggestedCallbackUrl(): string {
  return `${window.location.origin}/marketplace/callback`;
}

export default function MarketplaceApisPage(): React.ReactNode {
  const access = usePermission('marketplace.manage');
  const loader = useCallback(() => apiFetch<MarketplaceAppView[]>('marketplace/apps'), []);
  const accountsLoader = useCallback(() => apiFetch<MarketplaceOverview>('marketplace'), []);
  const { data, error, loading, reload } = useResource(loader, 'marketplace/apps');
  const accounts = useResource(accountsLoader, 'marketplace');
  const suggested = useSyncExternalStore(() => () => {}, suggestedCallbackUrl, () => '');
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);
  const [savedChannel, setSavedChannel] = useState<MarketplaceChannel | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [connectSaved, setConnectSaved] = useState<string | null>(null);

  if (!access.ready || (access.allowed && loading && !data)) return <LoadingState />;
  if (!access.allowed) return <ErrorState message="Sua função não administra os marketplaces." />;
  if (error && !data) return <ErrorState message={error} onRetry={reload} />;
  const apps = Array.isArray(data) ? data : [];

  async function run(key: string, action: () => Promise<void>, success: string) {
    setPending(key);
    setConnectError(null);
    setConnectSaved(null);
    try {
      await action();
      setConnectSaved(success);
      accounts.reload();
    } catch (caught) {
      setConnectError(caught instanceof ApiError ? caught.message : 'Não foi possível concluir a conexão.');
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
        description="Cadastre as chaves e conecte a loja do Mercado Livre, da Shopee e da Amazon. A senha fica guardada e não volta para esta tela."
        actions={
          <Button type="button" variant="secondary" asChild>
            <Link href="/marketplace">Voltar aos anúncios</Link>
          </Button>
        }
      />
      {connectError ? <InlineAlert>{connectError}</InlineAlert> : null}
      {connectSaved ? <InlineAlert tone="success">{connectSaved}</InlineAlert> : null}
      <section className="grid gap-3 md:grid-cols-3">
        {(accounts.data?.channels ?? []).map((channel) => (
          <article key={channel.channel} className="space-y-3 rounded-xl border border-border bg-surface p-4">
            <ChannelLogo channel={channel.channel} />
            <div>
              <h2 className="text-base font-semibold">{CHANNELS[channel.channel].title}</h2>
              <p className="mt-1 text-sm text-muted">
                {channel.account?.active
                  ? `Conectado${channel.account.sellerName ? `: ${channel.account.sellerName}` : ''}`
                  : 'Nenhuma conta conectada'}
              </p>
              {!channel.configured ? (
                <p className="mt-2 text-sm text-muted">Salve o aplicativo deste canal abaixo para liberar a conexão.</p>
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
      <section className="space-y-3 rounded-xl border border-border bg-surface p-4">
        <h2 className="flex items-center gap-1.5 text-base font-semibold">
          Endereço de retorno
          <FieldHelp label="Endereço de retorno">
            É o endereço para onde o Mercado Livre ou a Shopee devolve você depois de autorizar a loja. Copie e cole no aplicativo de cada um. Não mude o final /marketplace/callback. Só troque o começo, nos campos de cada canal aqui embaixo, quando o Kommex deixar de abrir neste computador e passar a abrir por outro endereço. O texto daqui e o texto de lá precisam ser iguais.
          </FieldHelp>
        </h2>
        <p className="text-sm text-muted">
          Copie este endereço e cole no aplicativo do Mercado Livre, da Shopee e da Amazon. Ele não abre uma tela de configuração: é só o caminho de volta para o Kommex.
        </p>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input readOnly aria-label="Endereço de retorno sugerido" value={suggested} />
          <Button type="button" variant="secondary" disabled={!suggested} onClick={() => void copyRedirect()}>
            {copied ? 'Copiado' : 'Copiar'}
          </Button>
        </div>
        {copyError ? <p className="text-sm text-danger">{copyError}</p> : null}
      </section>
      <div className="grid gap-3 md:grid-cols-3">
        {apps.map((app) => (
          <AppCard
            key={`${app.channel}:${app.clientId ?? ''}:${app.redirectUri ?? ''}:${app.apiHost ?? ''}:${suggested}`}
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
          apiHost:
            app.channel === 'MERCADO_LIVRE'
              ? undefined
              : apiHost.trim()
                ? apiHost.trim()
                : undefined,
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
      <Field id={`${app.channel}-id`} label={copy.idLabel} required info={copy.idInfo}>
        <Input id={`${app.channel}-id`} value={clientId} required maxLength={200} onChange={(event) => setClientId(event.target.value)} />
      </Field>
      <Field
        id={`${app.channel}-secret`}
        label={copy.secretLabel}
        required={!app.secretSet}
        info={copy.secretInfo}
        hint={app.secretSet ? 'Uma senha já está salva. Deixe em branco para mantê-la.' : 'A senha fica guardada e não aparece de novo.'}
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
      <Field id={`${app.channel}-redirect`} label="Endereço de retorno" required info={copy.redirectInfo}>
        <Input
          id={`${app.channel}-redirect`}
          value={redirectUri}
          required
          maxLength={300}
          onChange={(event) => setRedirectUri(event.target.value)}
        />
      </Field>
      {app.channel === 'AMAZON' ? (
        <Field
          id="amazon-app"
          label="ID do aplicativo"
          required
          hint="Formato amzn1.sp.solution."
          info="É o ID do aplicativo no Seller Central, o que a Amazon chama de application id. Não é o Client ID do Login with Amazon."
        >
          <Input id="amazon-app" value={apiHost} required maxLength={200} onChange={(event) => setApiHost(event.target.value)} />
        </Field>
      ) : null}
      {app.channel === 'SHOPEE' ? (
        <Field
          id="shopee-host"
          label="Endereço da Shopee"
          hint="Deixe em branco. O Kommex já usa o endereço oficial."
          info="Deixe em branco. O Kommex já fala com o endereço oficial da Shopee. Só preencha se a Shopee tiver passado outro endereço por escrito."
        >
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
