'use client';

import { IconArrowLeft } from '@tabler/icons-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback } from 'react';

import { SupplierForm } from '@/components/forms/supplier-form';
import { Button } from '@/components/ui/button';
import { ErrorState, LoadingState } from '@/components/ui/feedback';
import { PageHeader } from '@/components/ui/page';
import { apiFetch, normalizeSupplier } from '@/lib/api';
import { useResource } from '@/lib/use-resource';

export default function EditSupplierPage(): React.ReactNode {
  const { id } = useParams<{ id: string }>();
  const loader = useCallback(
    async () => normalizeSupplier(await apiFetch(`suppliers/${encodeURIComponent(id)}`)),
    [id],
  );
  const { data, error, loading, reload } = useResource(loader, `suppliers/${id}`);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Editar fornecedor"
        description="Atualize os dados mantendo o histórico do cadastro."
        actions={
          <Button variant="secondary" asChild>
            <Link href={`/fornecedores/${encodeURIComponent(id)}`}>
              <IconArrowLeft className="size-4" />
              Voltar
            </Link>
          </Button>
        }
      />
      {loading ? <LoadingState label="Carregando fornecedor..." /> : null}
      {error ? <ErrorState message={error} onRetry={reload} /> : null}
      {data ? <SupplierForm supplier={data} /> : null}
    </div>
  );
}
