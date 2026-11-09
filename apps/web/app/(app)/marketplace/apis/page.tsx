'use client';

import type { MarketplaceAppView, MarketplaceChannel, MarketplaceChannelView, MarketplaceOverview } from '@kommex/contracts';
import { IconCopy, IconEye, IconEyeOff } from '@tabler/icons-react';
import Link from 'next/link';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';

import { Button } from '@/components/ui/button';
import { ErrorState, InlineAlert, LoadingState } from '@/components/ui/feedback';
import { Field, FieldHelp, Input } from '@/components/ui/fields';
import { Badge, PageHeader } from '@/components/ui/page';
import { usePermission } from '@/lib/access';
import { ApiError, apiFetch } from '@/lib/api';
import { useResource } from '@/lib/use-resource';

import { ChannelLogo } from '../channel-logo';
import { describeFailure } from '@/lib/failure';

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
      'Tem que ser igual ao endereço cadastrado no aplicativo do canal. O caminho precisa ser /marketplace/callback. Use o endereço do topo enquanto o Kommex abre neste computador.',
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
      'Tem que ser igual ao endereço cadastrado no aplicativo da Shopee. O caminho precisa ser /marketplace/callback. Use o endereço do topo enquanto o Kommex abre neste computador.',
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
      'Tem que ser igual ao endereço cadastrado no Seller Central. O caminho precisa ser /marketplace/callback.',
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

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);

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
      setConnectError(describeFailure(caught, 'Não foi possível concluir a conexão.'));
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

  const ordered = (['MERCADO_LIVRE', 'SHOPEE', 'AMAZON'] as const).flatMap((channel) => {
    const app = apps.find((item) => item.channel === channel);
    if (!app) return [];
    return [{ app, status: accounts.data?.channels.find((item) => item.channel === channel) ?? null }];
  });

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
      <section className="rounded-2xl border border-border bg-surface p-5 shadow-card">
        <h2 className="flex items-center gap-1.5 text-base font-semibold">
          Endereço de retorno
          <FieldHelp label="Endereço de retorno">
            É o caminho para onde o canal devolve você depois de autorizar a loja. Cole o mesmo texto no aplicativo do Mercado Livre, da Shopee e da Amazon. O caminho precisa continuar /marketplace/callback. Só troque o começo, no campo de cada canal, quando o Kommex passar a abrir por outro endereço.
          </FieldHelp>
        </h2>
        <p className="mt-1 text-sm text-muted">
          Copie este endereço uma vez e cadastre nos três aplicativos. Ele só devolve você ao Kommex. Não abre uma tela de configuração.
        </p>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <Input readOnly aria-label="Endereço de retorno" value={suggested} />
          <Button type="button" variant="secondary" className="whitespace-nowrap" disabled={!suggested} onClick={() => void copyRedirect()}>
            <IconCopy className="size-4" />
            {copied ? 'Copiado!' : 'Copiar'}
          </Button>
        </div>
        {copyError ? <p className="mt-2 text-sm text-danger">{copyError}</p> : null}
      </section>
      {accounts.error ? <InlineAlert>{accounts.error}</InlineAlert> : null}
      <div className="grid gap-3 xl:grid-cols-3">
        {ordered.map(({ app, status }) => (
          <AppCard
            key={`${app.channel}:${app.clientId ?? ''}:${app.redirectUri ?? ''}:${app.apiHost ?? ''}:${suggested}`}
            app={app}
            status={status}
            statusLoading={accounts.loading && !accounts.data}
            suggested={suggested}
            saved={savedChannel === app.channel}
            connectPending={pending !== null}
            onConnect={() => void connect(app.channel)}
            onDisconnect={() => {
              if (!status?.account) return;
              void run(
                `disconnect:${status.account.id}`,
                async () => {
                  await apiFetch(`marketplace/accounts/${status.account?.id}/disconnect`, { method: 'POST' });
                },
                'Conta desconectada. Os anúncios param de receber estoque até conectar de novo.',
              );
            }}
            onSaved={() => {
              setSavedChannel(app.channel);
              reload();
              accounts.reload();
            }}
          />
        ))}
      </div>
      <p className="text-xs leading-relaxed text-muted">
        O segredo é cifrado no servidor e não volta para esta tela. Deixe o campo em branco para manter o que já foi salvo.
      </p>
    </div>
  );
}

function AppCard({
  app,
  status,
  statusLoading,
  suggested,
  saved,
  connectPending,
  onConnect,
  onDisconnect,
  onSaved,
}: {
  app: MarketplaceAppView;
  status: MarketplaceChannelView | null;
  statusLoading: boolean;
  suggested: string;
  saved: boolean;
  connectPending: boolean;
  onConnect: () => void;
  onDisconnect: () => void;
  onSaved: () => void;
}): React.ReactNode {
  const copy = CHANNELS[app.channel];
  const [clientId, setClientId] = useState(app.clientId ?? '');
  const [clientSecret, setClientSecret] = useState('');
  const [showSecret, setShowSecret] = useState(false);
  const [redirectUri, setRedirectUri] = useState(app.redirectUri ?? suggested);
  const [apiHost, setApiHost] = useState(app.apiHost ?? '');
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const connection = connectionStatus(status, statusLoading);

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
      if (error instanceof ApiError) setFailure(describeFailure(error, 'Não foi possível salvar o aplicativo.'));
      else if (error instanceof TypeError) setFailure('Informe um endereço de retorno válido.');
      else setFailure('Não foi possível salvar o aplicativo.');
    } finally {
      setPending(false);
    }
  }

  return (
    <form
      className="flex flex-col gap-3 rounded-2xl border border-border bg-surface p-4 shadow-card transition-colors hover:border-primary/30"
      onSubmit={(event) => void save(event)}
    >
      <ChannelLogo channel={app.channel} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">{copy.title}</h2>
        <Badge tone={connection.tone}>
          <span className={`mr-1.5 size-1.5 self-center rounded-full ${connection.dot}`} />
          {connection.label}
        </Badge>
      </div>
      <p className="text-sm text-muted">
        {status?.account?.active && status.account.sellerName
          ? status.account.sellerName
          : copy.help}
      </p>
      {status && !status.configured ? (
        <p className="text-sm text-muted">Salve as credenciais para liberar a conexão.</p>
      ) : null}
      {failure ? <InlineAlert>{failure}</InlineAlert> : null}
      {saved ? <InlineAlert tone="success">Credenciais salvas. O segredo não volta para esta tela.</InlineAlert> : null}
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
        <div className="relative">
          <Input
            id={`${app.channel}-secret`}
            className="pr-12"
            type={showSecret ? 'text' : 'password'}
            autoComplete="new-password"
            value={clientSecret}
            required={!app.secretSet}
            maxLength={500}
            onChange={(event) => setClientSecret(event.target.value)}
          />
          <button
            type="button"
            className="absolute right-2 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-full text-muted hover:text-foreground"
            aria-label={showSecret ? 'Ocultar segredo' : 'Mostrar segredo'}
            onClick={() => setShowSecret((value) => !value)}
          >
            {showSecret ? <IconEyeOff className="size-4" /> : <IconEye className="size-4" />}
          </button>
        </div>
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
      <div className="mt-auto flex flex-col gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? 'Salvando...' : 'Salvar credenciais'}
        </Button>
        <Button type="button" variant="secondary" disabled={connectPending || (status != null && !status.configured)} onClick={onConnect}>
          {status?.account?.active ? 'Reconectar' : 'Conectar conta'}
        </Button>
        {status?.account?.active ? (
          <Button type="button" variant="secondary" disabled={connectPending} onClick={onDisconnect}>
            Desconectar
          </Button>
        ) : null}
      </div>
    </form>
  );
}

function connectionStatus(
  status: MarketplaceChannelView | null,
  loading: boolean,
): { label: string; tone: 'success' | 'warning' | 'neutral'; dot: string } {
  if (loading) return { label: 'Carregando', tone: 'neutral', dot: 'bg-foreground/30' };
  const account = status?.account;
  if (!account?.active) return { label: 'Desconectado', tone: 'neutral', dot: 'bg-foreground/30' };
  const expires = new Date(account.expiresAt).getTime();
  if (Number.isFinite(expires) && expires <= Date.now()) {
    return { label: 'Reautenticar', tone: 'warning', dot: 'bg-warning' };
  }
  return { label: 'Conectado', tone: 'success', dot: 'bg-success' };
}
