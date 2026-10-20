'use client';

import type { MarketplaceAppView, MarketplaceChannel } from '@kommex/contracts';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import { ErrorState, InlineAlert, LoadingState } from '@/components/ui/feedback';
import { Field, FieldHelp, Input } from '@/components/ui/fields';
import { PageHeader } from '@/components/ui/page';
import { usePermission } from '@/lib/access';
import { ApiError, apiFetch } from '@/lib/api';
import { useResource } from '@/lib/use-resource';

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
        description="Cole aqui o número e a senha do aplicativo criado no Mercado Livre e na Shopee. A senha fica guardada e não volta para esta tela."
        actions={
          <Button type="button" variant="secondary" asChild>
            <Link href="/marketplace">Voltar aos anúncios</Link>
          </Button>
        }
      />
      <section className="space-y-3 rounded-xl border border-border bg-surface p-4">
        <h2 className="flex items-center gap-1.5 text-base font-semibold">
          Endereço de retorno
          <FieldHelp label="Endereço de retorno">
            É o endereço para onde o Mercado Livre ou a Shopee devolve você depois de autorizar a loja. Copie e cole no aplicativo de cada um. Não mude o final /marketplace/callback. Só troque o começo, nos campos de cada canal aqui embaixo, quando o Kommex deixar de abrir neste computador e passar a abrir por outro endereço. O texto daqui e o texto de lá precisam ser iguais.
          </FieldHelp>
        </h2>
        <p className="text-sm text-muted">
          Copie este endereço e cole no aplicativo do Mercado Livre e no da Shopee. Ele não abre uma tela de configuração: é só o caminho de volta para o Kommex.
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
