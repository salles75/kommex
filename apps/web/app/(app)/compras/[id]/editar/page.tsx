'use client';

import { useParams } from 'next/navigation';
import { useCallback } from 'react';

import { ErrorState, LoadingState } from '@/components/ui/feedback';
import { PurchaseOrderForm } from '@/components/forms/purchase-order-form';
import { apiFetch, normalizePurchaseOrder } from '@/lib/api';
import { useResource } from '@/lib/use-resource';

export default function EditPurchasePage(): React.ReactNode {
  const { id } = useParams<{ id: string }>();
  const loader = useCallback(
    async () =>
      normalizePurchaseOrder(await apiFetch(`purchases/orders/${encodeURIComponent(id)}`)),
    [id],
  );
  const { data, error, loading, reload } = useResource(loader, `purchases/orders/${id}`);

  if (loading) return <LoadingState label="Carregando compra..." />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (!data) return null;
  if (data.status.toUpperCase() !== 'DRAFT') {
    return <ErrorState message="Somente compras em rascunho podem ser editadas." />;
  }

  return <PurchaseOrderForm order={data} />;
}
