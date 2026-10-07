'use client';

import { IconArrowLeft } from '@tabler/icons-react';
import Link from 'next/link';
import { useCallback } from 'react';

import { PriceListForm } from '@/components/forms/price-list-form';
import { Button } from '@/components/ui/button';
import { ErrorState, LoadingState } from '@/components/ui/feedback';
import { PageHeader } from '@/components/ui/page';
import { apiFetch, normalizeProducts } from '@/lib/api';
import { useResource } from '@/lib/use-resource';

export default function NewPriceListPage(): React.ReactNode {
  const loader = useCallback(
    async () =>
      normalizeProducts(await apiFetch('products')).filter(
        (product) => product.status === 'ACTIVE',
      ),
    [],
  );
  const { data, error, loading, reload } = useResource(loader, { key: 'screen:products-active', tags: ['products'] });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Nova lista de preço"
        description="Defina a vigência e os preços usados nas vendas."
        actions={
          <Button variant="secondary" asChild>
            <Link href="/precos">
              <IconArrowLeft className="size-4" />
              Voltar
            </Link>
          </Button>
        }
      />
      {loading ? <LoadingState label="Carregando produtos..." /> : null}
      {error ? <ErrorState message={error} onRetry={reload} /> : null}
      {data ? <PriceListForm products={data} /> : null}
    </div>
  );
}
