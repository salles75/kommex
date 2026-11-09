'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

import { Button } from '@/components/ui/button';
import { InlineAlert } from '@/components/ui/feedback';
import { ApiError, apiFetch } from '@/lib/api';
import { describeFailure } from '@/lib/failure';

function callbackProblem(search: string): string | null {
  const params = new URLSearchParams(search);
  const providerError = params.get('error_description') ?? params.get('error');
  if (providerError) return providerError;
  const code = params.get('code') ?? params.get('spapi_oauth_code');
  if (!code || !params.get('state')) {
    return 'A autorização voltou sem o código da conta.';
  }
  return null;
}

export default function MarketplaceCallbackPage(): React.ReactNode {
  const router = useRouter();
  const started = useRef(false);
  const [asyncFailure, setAsyncFailure] = useState<string | null>(null);
  const search = useSyncExternalStore(
    () => () => {},
    () => window.location.search,
    () => null as string | null,
  );
  const failure = search == null ? null : (asyncFailure ?? callbackProblem(search));

  useEffect(() => {
    if (search == null || started.current || callbackProblem(search)) return;
    started.current = true;
    const params = new URLSearchParams(search);
    const code = params.get('code') ?? params.get('spapi_oauth_code') ?? '';
    const state = params.get('state') ?? '';
    const shopId = params.get('shop_id') ?? undefined;
    const sellerId = params.get('selling_partner_id') ?? undefined;
    void apiFetch('marketplace/connect', {
      method: 'POST',
      body: JSON.stringify({
        code,
        state,
        ...(shopId ? { shopId } : {}),
        ...(sellerId ? { sellerId } : {}),
      }),
    })
      .then(() => router.replace('/marketplace'))
      .catch((caught: unknown) => {
        setAsyncFailure(describeFailure(caught, 'Não foi possível conectar a conta.'));
      });
  }, [router, search]);

  return (
    <section className="mx-auto max-w-lg space-y-4 py-10">
      <h1 className="text-2xl font-semibold tracking-[-0.03em] text-foreground">Marketplace</h1>
      {failure ? (
        <>
          <InlineAlert>{failure}</InlineAlert>
          <Button asChild>
            <Link href="/marketplace">Voltar para o marketplace</Link>
          </Button>
        </>
      ) : (
        <p className="text-sm text-muted">Conectando a conta...</p>
      )}
    </section>
  );
}
