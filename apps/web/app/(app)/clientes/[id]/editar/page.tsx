'use client';

import { IconArrowLeft } from '@tabler/icons-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback } from 'react';

import { CustomerForm } from '@/components/forms/customer-form';
import { Button } from '@/components/ui/button';
import { ErrorState, LoadingState } from '@/components/ui/feedback';
import { PageHeader } from '@/components/ui/page';
import { apiFetch, normalizeCustomer } from '@/lib/api';
import { useResource } from '@/lib/use-resource';

export default function EditCustomerPage(): React.ReactNode {
  const { id } = useParams<{ id: string }>();
  const loader = useCallback(
    async () => normalizeCustomer(await apiFetch(`customers/${encodeURIComponent(id)}`)),
    [id],
  );
  const { data, error, loading, reload } = useResource(loader, `customers/${id}`);
  return (
    <div className="space-y-6">
      <PageHeader
        title="Editar cliente"
        description="Atualize os dados mantendo o histórico do cadastro."
        actions={
          <Button variant="secondary" asChild>
            <Link href={`/clientes/${id}`}>
              <IconArrowLeft className="size-4" />
              Voltar
            </Link>
          </Button>
        }
      />
      {loading ? <LoadingState label="Carregando cliente..." /> : null}
      {error ? <ErrorState message={error} onRetry={reload} /> : null}
      {data ? <CustomerForm customer={data} /> : null}
    </div>
  );
}
