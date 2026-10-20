'use client';

import { useCallback } from 'react';
import { useSearchParams } from 'next/navigation';

import { ProductForm } from '@/components/forms/product-form';
import { ErrorState, LoadingState } from '@/components/ui/feedback';
import { apiFetch, normalizeProduct } from '@/lib/api';
import { useResource } from '@/lib/use-resource';

export function NewProductForm(): React.ReactNode {
  const sourceId = useSearchParams().get('copiar');
  const loader = useCallback(async () => {
    if (!sourceId) return null;
    return normalizeProduct(await apiFetch(`products/${encodeURIComponent(sourceId)}`));
  }, [sourceId]);
  const { data, error, loading, reload } = useResource(loader, `product-copy:${sourceId ?? 'new'}`);

  if (sourceId && loading) return <LoadingState label="Carregando o item para copiar..." />;
  if (sourceId && error) return <ErrorState message={error} onRetry={reload} />;

  return (
    <ProductForm
      key={data?.id ?? 'new'}
      product={data ?? undefined}
      copying={Boolean(data)}
    />
  );
}
