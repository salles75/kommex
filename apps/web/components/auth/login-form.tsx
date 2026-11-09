'use client';

import { IconArrowRight, IconEye, IconEyeOff, IconLoader2 } from '@tabler/icons-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/fields';
import { InlineAlert } from '@/components/ui/feedback';
import type { LoginRequest } from '@/lib/contract-types';
import { ApiError, httpError } from '@/lib/api';
import { describeFailure } from '@/lib/failure';
import { prefetchRoute } from '@/lib/preload';
import { resetResourceCache } from '@/lib/resource-cache';
import { clearSessionCache, loadSession } from '@/lib/session';

export function LoginForm({ destination }: { destination: string }): React.ReactNode {
  const router = useRouter();
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);

    const form = new FormData(event.currentTarget);
    const input: LoginRequest = {
      organizationSlug: String(form.get('organizationSlug') ?? '')
        .trim()
        .toLowerCase(),
      email: String(form.get('email') ?? '')
        .trim()
        .toLowerCase(),
      password: String(form.get('password') ?? ''),
    };

    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      });
      const raw = await response.text();
      let payload: unknown = null;
      if (raw) {
        try {
          payload = JSON.parse(raw) as unknown;
        } catch {
          throw new ApiError(
            'O servidor de autenticação não respondeu corretamente.',
            response.status,
            'CONTRACT',
            raw.slice(0, 2000),
          );
        }
      }
      if (!response.ok) throw httpError(payload, response.status);
      resetResourceCache();
      clearSessionCache();
      await Promise.race([
        Promise.all([prefetchRoute(destination), loadSession().catch(() => null)]),
        new Promise((resolve) => setTimeout(resolve, 4000)),
      ]);
      router.replace(destination);
      router.refresh();
    } catch (caught) {
      setError(
        describeFailure(caught, 'Não foi possível entrar. Tente novamente.'),
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form className="mt-7 space-y-5" onSubmit={submit}>
      {error ? <InlineAlert>{error}</InlineAlert> : null}
      <Field id="organizationSlug" label="Organização" required>
        <Input
          id="organizationSlug"
          name="organizationSlug"
          type="text"
          autoComplete="organization"
          placeholder="identificador-da-organizacao"
          required
          autoFocus
        />
      </Field>
      <Field id="email" label="E-mail" required>
        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          placeholder="voce@empresa.com.br"
          required
        />
      </Field>
      <Field id="password" label="Senha" required>
        <div className="relative">
          <Input
            id="password"
            name="password"
            type={showPassword ? 'text' : 'password'}
            autoComplete="current-password"
            className="pr-12"
            required
          />
          <button
            type="button"
            className="absolute right-1 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-md text-muted hover:text-foreground"
            aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
            onClick={() => setShowPassword((visible) => !visible)}
          >
            {showPassword ? <IconEyeOff className="size-5" /> : <IconEye className="size-5" />}
          </button>
        </div>
      </Field>
      <Button className="w-full" type="submit" disabled={submitting}>
        {submitting ? (
          <>
            <IconLoader2 className="size-4 animate-spin motion-reduce:animate-none" />
            Entrando...
          </>
        ) : (
          <>
            Entrar
            <IconArrowRight className="size-4" />
          </>
        )}
      </Button>
    </form>
  );
}
