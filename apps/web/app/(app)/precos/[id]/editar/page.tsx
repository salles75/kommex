'use client';

import { IconArrowLeft } from '@tabler/icons-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback } from 'react';

import { PriceListForm } from '@/components/forms/price-list-form';
import { Button } from '@/components/ui/button';
import { ErrorState, LoadingState } from '@/components/ui/feedback';
import { PageHeader } from '@/components/ui/page';
import { apiFetch, normalizePriceList, normalizeProducts } from '@/lib/api';
import { useResource } from '@/lib/use-resource';

export default function EditPriceListPage(): React.ReactNode {
  const { id } = useParams<{ id: string }>();
  const loader = useCallback(async () => {
    const [listPayload, productsPayload] = await Promise.all([
      apiFetch(`pricing/lists/${encodeURIComponent(id)}`),
      apiFetch('products'),
    ]);
    return {
      list: normalizePriceList(listPayload),
      products: normalizeProducts(productsPayload).filter((product) => product.status === 'ACTIVE'),
    };
  }, [id]);
  const { data, error, loading, reload } = useResource(loader, { key: `pricing/lists/${id}+products`, tags: ['pricing', 'products'] });

  return (
    <div className="space-y-6">
      <PageHeader
        title={data ? `Editar ${data.list.name}` : 'Editar lista de preço'}
        description="Altere vigência, situação e os preços desta tabela."
        actions={
          <Button variant="secondary" asChild>
            <Link href={data ? `/precos/${data.list.id}` : '/precos'}>
              <IconArrowLeft className="size-4" />
              Voltar
            </Link>
          </Button>
        }
      />
      {loading ? <LoadingState label="Carregando lista de preço..." /> : null}
      {error ? <ErrorState message={error} onRetry={reload} /> : null}
      {data ? <PriceListForm priceList={data.list} products={data.products} /> : null}
    </div>
  );
}
