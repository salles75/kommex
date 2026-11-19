'use client';

import { useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import { InlineAlert } from '@/components/ui/feedback';
import { Field, Input } from '@/components/ui/fields';
import { Card, PageHeader } from '@/components/ui/page';
import { apiFetch } from '@/lib/api';
import { describeFailure } from '@/lib/failure';
import { clearSessionCache, loadSession } from '@/lib/session';

export default function AccountPage(): React.ReactNode {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let active = true;
    void loadSession({ fresh: true })
      .then((session) => {
        if (!active || !session) return;
        setName(session.name);
        setEmail(session.email);
      })
      .finally(() => {
        if (active) setReady(true);
      });
    return () => {
      active = false;
    };
  }, []);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    setSaved(false);
    const form = new FormData(event.currentTarget);
    const password = String(form.get('password') ?? '');
    try {
      await apiFetch('auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim(),
          currentPassword: String(form.get('currentPassword') ?? ''),
          ...(password ? { password } : {}),
        }),
      });
      clearSessionCache();
      await loadSession({ fresh: true });
      window.dispatchEvent(new Event('kommex-session'));
      setSaved(true);
      event.currentTarget.reset();
    } catch (caught) {
      setError(describeFailure(caught, 'Não foi possível salvar os seus dados.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader
        title="Meus dados"
        description="O acesso chega pelo administrador da empresa. Aqui você altera o seu nome, o e-mail e a senha."
      />
      <Card className="mt-6 px-5 py-5">
        <form className="space-y-5" onSubmit={submit}>
          {error ? <InlineAlert>{error}</InlineAlert> : null}
          {saved ? <InlineAlert tone="success">Dados atualizados.</InlineAlert> : null}
          <Field id="account-name" label="Nome" required>
            <Input
              id="account-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              autoComplete="name"
              required
              disabled={!ready || saving}
            />
          </Field>
          <Field id="account-email" label="E-mail" required>
            <Input
              id="account-email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="username"
              required
              disabled={!ready || saving}
            />
          </Field>
          <Field id="account-current-password" label="Senha atual" required>
            <Input
              id="account-current-password"
              name="currentPassword"
              type="password"
              autoComplete="current-password"
              required
              disabled={!ready || saving}
            />
          </Field>
          <Field id="account-password" label="Nova senha" hint="Deixe em branco para manter a senha atual. A nova precisa ter no mínimo 8 caracteres.">
            <Input
              id="account-password"
              name="password"
              type="password"
              autoComplete="new-password"
              minLength={8}
              disabled={!ready || saving}
            />
          </Field>
          <Button type="submit" disabled={!ready || saving}>
            {saving ? 'Salvando...' : 'Salvar'}
          </Button>
        </form>
      </Card>
    </div>
  );
}
