'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { InlineAlert } from '@/components/ui/feedback';
import { ApiError, apiFetch } from '@/lib/api';

export default function MarketplaceCallbackPage(): React.ReactNode {
  const router = useRouter();
  const started = useRef(false);
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    const state = params.get('state');
    const shopId = params.get('shop_id') ?? undefined;
    const providerError = params.get('error_description') ?? params.get('error');
    if (providerError) {
      setFailure(providerError);
      return;
    }
    if (!code || !state) {
      setFailure('A autorização voltou sem o código da conta.');
      return;
    }
    void apiFetch('marketplace/connect', {
      method: 'POST',
      body: JSON.stringify({ code, state, ...(shopId ? { shopId } : {}) }),
    })
      .then(() => router.replace('/marketplace'))
      .catch((caught: unknown) => {
        setFailure(caught instanceof ApiError ? caught.message : 'Não foi possível conectar a conta.');
      });
  }, [router]);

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
