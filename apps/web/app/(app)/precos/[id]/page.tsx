'use client';

import { IconArrowLeft, IconPencil } from '@tabler/icons-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback } from 'react';

import { DetailGrid, DetailItem } from '@/components/forms/form-layout';
import { Button } from '@/components/ui/button';
import { ErrorState, LoadingState } from '@/components/ui/feedback';
import { Badge, Card, PageHeader } from '@/components/ui/page';
import { apiFetch, normalizePriceList } from '@/lib/api';
import { formatCurrency, formatDate, humanizeStatus } from '@/lib/format';
import { useResource } from '@/lib/use-resource';

export default function PriceListDetailPage(): React.ReactNode {
  const { id } = useParams<{ id: string }>();
  const loader = useCallback(
    async () => normalizePriceList(await apiFetch(`pricing/lists/${encodeURIComponent(id)}`)),
    [id],
  );
  const { data, error, loading, reload } = useResource(loader, `pricing/lists/${id}`);

  return (
    <div className="space-y-6">
      <PageHeader
        title={data?.name ?? 'Lista de preço'}
        description={data?.code ? `Código ${data.code}` : 'Preços vigentes desta tabela.'}
        actions={
          <>
            <Button variant="secondary" asChild>
              <Link href="/precos">
                <IconArrowLeft className="size-4" />
                Voltar
              </Link>
            </Button>
            {data ? (
              <Button asChild>
                <Link href={`/precos/${id}/editar`}>
                  <IconPencil className="size-4" />
                  Editar
                </Link>
              </Button>
            ) : null}
          </>
        }
      />
      {loading ? <LoadingState label="Carregando lista de preço..." /> : null}
      {error ? <ErrorState message={error} onRetry={reload} /> : null}
      {data ? (
        <>
          <Card className="p-5 sm:p-6">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-lg font-semibold">Dados da lista</h2>
              <Badge tone={data.status === 'ACTIVE' ? 'success' : 'neutral'}>
                {humanizeStatus(data.status)}
              </Badge>
            </div>
            <DetailGrid>
              <DetailItem label="Tipo" value={humanizeStatus(data.kind)} />
              <DetailItem label="Padrão da organização" value={data.isDefault ? 'Sim' : 'Não'} />
              <DetailItem label="Vigência inicial" value={data.validFrom} />
              <DetailItem label="Vigência final" value={data.validTo} />
              <DetailItem label="Atualizada em" value={formatDate(data.updatedAt)} />
            </DetailGrid>
          </Card>
          <Card>
            <div className="border-b p-5 sm:px-6">
              <h2 className="text-lg font-semibold">Itens</h2>
              <p className="mt-1 text-sm text-muted">
                {data.items.length} {data.items.length === 1 ? 'produto' : 'produtos'} com preço
                específico.
              </p>
            </div>
            {data.items.length ? (
              <div className="divide-y">
                {data.items.map((item) => (
                  <div
                    key={item.productId}
                    className="grid gap-2 p-5 sm:grid-cols-[minmax(0,1fr)_10rem] sm:items-center sm:px-6"
                  >
                    <div>
                      <p className="font-medium">{item.productName ?? item.productId}</p>
                      <p className="text-xs text-muted">{item.sku ?? 'SKU não informado'}</p>
                    </div>
                    <p className="font-semibold sm:text-right">{formatCurrency(item.price)}</p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="p-6 text-sm text-muted">
                Esta lista não tem itens. A venda usará o preço do cadastro do produto.
              </p>
            )}
          </Card>
        </>
      ) : null}
    </div>
  );
}
