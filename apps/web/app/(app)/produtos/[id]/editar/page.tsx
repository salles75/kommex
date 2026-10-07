'use client';

import { IconArrowLeft } from '@tabler/icons-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback } from 'react';

import { ProductForm } from '@/components/forms/product-form';
import { Button } from '@/components/ui/button';
import { ErrorState, LoadingState } from '@/components/ui/feedback';
import { PageHeader } from '@/components/ui/page';
import { apiFetch, normalizeProduct } from '@/lib/api';
import { useResource } from '@/lib/use-resource';

export default function EditProductPage(): React.ReactNode {
  const { id } = useParams<{ id: string }>();
  const loader = useCallback(
    async () => normalizeProduct(await apiFetch(`products/${encodeURIComponent(id)}`)),
    [id],
  );
  const { data, error, loading, reload } = useResource(loader, `products/${id}`);
  return (
    <div className="space-y-6">
      <PageHeader
        title="Editar produto"
        description="Atualize catálogo, preços, estoque, fiscal e logística."
        actions={
          <Button variant="secondary" asChild>
            <Link href={`/produtos/${id}`}>
              <IconArrowLeft className="size-4" />
              Voltar
            </Link>
          </Button>
        }
      />
      {loading ? <LoadingState label="Carregando produto..." /> : null}
      {error ? <ErrorState message={error} onRetry={reload} /> : null}
      {data ? <ProductForm product={data} /> : null}
    </div>
  );
}
