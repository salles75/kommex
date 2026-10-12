'use client';

import { useParams, useSearchParams } from 'next/navigation';
import { Suspense, useCallback } from 'react';

import { PrintSheet, type PrintSheetData } from '@/components/printing/print-sheet';
import { ErrorState, LoadingState } from '@/components/ui/feedback';
import { apiFetch } from '@/lib/api';
import { useResource } from '@/lib/use-resource';

export default function SalePrintRoute(): React.ReactNode {
  return (
    <Suspense fallback={<LoadingState label="Preparando impressão..." />}>
      <SalePrintPage />
    </Suspense>
  );
}

function SalePrintPage(): React.ReactNode {
  const { id } = useParams<{ id: string }>();
  const search = useSearchParams();
  const kind = search.get('kind') === 'INVOICE' ? 'INVOICE' : 'RECEIPT';
  const loader = useCallback(
    () => apiFetch<PrintSheetData>(`printing/sales/${encodeURIComponent(id)}?kind=${kind}`),
    [id, kind],
  );
  const { data, error, loading } = useResource(loader, `sales/orders/${id}/print`);
  if (loading) return <LoadingState label="Preparando impressão..." />;
  if (error || !data) return <ErrorState message={error ?? 'Não foi possível montar a impressão.'} />;
  return <PrintSheet document={data} saleId={id} kind={kind} />;
}
