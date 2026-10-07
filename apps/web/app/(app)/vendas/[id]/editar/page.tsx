'use client';

import { useParams } from 'next/navigation';
import { useCallback } from 'react';

import { ErrorState, LoadingState } from '@/components/ui/feedback';
import { SaleOrderForm } from '@/components/forms/sale-order-form';
import { apiFetch, normalizeOrder } from '@/lib/api';
import { useResource } from '@/lib/use-resource';

export default function EditSalePage(): React.ReactNode {
  const { id } = useParams<{ id: string }>();
  const loader = useCallback(
    async () => normalizeOrder(await apiFetch(`sales/orders/${encodeURIComponent(id)}`)),
    [id],
  );
  const { data, error, loading, reload } = useResource(loader, `sales/orders/${id}`);

  if (loading) return <LoadingState label="Carregando pedido..." />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (!data) return null;
  if (data.status.toUpperCase() !== 'DRAFT') {
    return <ErrorState message="Somente pedidos em rascunho podem ser editados." />;
  }

  return <SaleOrderForm order={data} />;
}
