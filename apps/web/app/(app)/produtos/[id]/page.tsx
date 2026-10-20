'use client';

import { IconArrowLeft, IconCopy, IconPencil } from '@tabler/icons-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback } from 'react';

import { DeleteProductButton } from '@/components/catalog/delete-product-button';
import { DetailGrid, DetailItem } from '@/components/forms/form-layout';
import { Button } from '@/components/ui/button';
import { ErrorState, LoadingState } from '@/components/ui/feedback';
import { Badge, Card, PageHeader } from '@/components/ui/page';
import { apiFetch, normalizeProduct } from '@/lib/api';
import { formatCurrency, formatDate, formatNumber, humanizeStatus } from '@/lib/format';
import { useResource } from '@/lib/use-resource';

export default function ProductDetailPage(): React.ReactNode {
  const { id } = useParams<{ id: string }>();
  const loader = useCallback(
    async () => normalizeProduct(await apiFetch(`products/${encodeURIComponent(id)}`)),
    [id],
  );
  const { data, error, loading, reload } = useResource(loader, `products/${id}`);
  return (
    <div className="space-y-6">
      <PageHeader
        title={data?.name ?? 'Detalhes do produto'}
        description={
          data?.sku || data?.code ? `Código ${data.sku ?? data.code}` : 'Cadastro completo do item.'
        }
        actions={
          <>
            <Button variant="secondary" asChild>
              <Link href="/produtos">
                <IconArrowLeft className="size-4" />
                Voltar
              </Link>
            </Button>
            {data ? (
              <>
                <Button variant="secondary" asChild>
                  <Link href={`/produtos/novo?copiar=${encodeURIComponent(id)}`}>
                    <IconCopy className="size-4" />
                    Duplicar
                  </Link>
                </Button>
                <Button asChild>
                  <Link href={`/produtos/${id}/editar`}>
                    <IconPencil className="size-4" />
                    Editar
                  </Link>
                </Button>
                <DeleteProductButton productId={id} productName={data.name} />
              </>
            ) : null}
          </>
        }
      />
      {loading ? <LoadingState label="Carregando produto..." /> : null}
      {error ? <ErrorState message={error} onRetry={reload} /> : null}
      {data ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card className="p-5 sm:p-6">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-lg font-semibold">Identificação</h2>
              <Badge tone={data.active ? 'success' : 'neutral'}>
                {data.active ? 'Ativo' : 'Inativo'}
              </Badge>
            </div>
            <DetailGrid>
              <DetailItem label="Tipo" value={data.kind === 'SERVICE' ? 'Serviço' : 'Produto'} />
              <DetailItem label="Unidade" value={data.unit} />
              <DetailItem label="Código / Referência" value={data.sku ?? data.code} />
              <DetailItem label="Código de barras" value={data.barcode} />
              <DetailItem label="Categoria" value={data.category} />
              <DetailItem label="Marca" value={data.brand} />
              <DetailItem label="Descrição" value={data.description} wide />
            </DetailGrid>
          </Card>
          <Card className="p-5 sm:p-6">
            <h2 className="text-lg font-semibold">Preços</h2>
            <DetailGrid>
              <DetailItem label="Custo" value={formatCurrency(data.costPrice)} />
              <DetailItem
                label="Markup varejo"
                value={data.markupPercent == null ? null : `${formatNumber(data.markupPercent)}%`}
              />
              <DetailItem label="Venda" value={formatCurrency(data.price)} />
              <DetailItem
                label="Markup atacado"
                value={
                  data.wholesaleMarkupPercent == null ? null : `${formatNumber(data.wholesaleMarkupPercent)}%`
                }
              />
              <DetailItem label="Mínimo" value={formatCurrency(data.minimumPrice)} />
              <DetailItem label="Atacado" value={formatCurrency(data.wholesalePrice)} />
            </DetailGrid>
          </Card>
          <Card className="p-5 sm:p-6">
            <h2 className="text-lg font-semibold">Estoque</h2>
            <DetailGrid>
              <DetailItem label="Controle" value={data.trackStock ? 'Ativo' : 'Desativado'} />
              <DetailItem
                label="Estoque mínimo"
                value={
                  data.minimumStockMode === 'MANUAL'
                    ? formatNumber(data.minimumStock)
                    : `${formatNumber(data.effectiveMinimumStock)} (automático)`
                }
              />
              <DetailItem
                label="Sugestão pelas vendas"
                value={formatNumber(data.suggestedMinimumStock)}
              />
              <DetailItem
                label="Tipo de estocagem"
                value={data.storageType ? humanizeStatus(data.storageType) : 'Sugerir pelo giro'}
              />
              <DetailItem label="Máximo" value={formatNumber(data.maximumStock)} />
            </DetailGrid>
          </Card>
          <Card className="p-5 sm:p-6">
            <h2 className="text-lg font-semibold">Fiscal</h2>
            <DetailGrid>
              <DetailItem label="NCM" value={data.ncm} />
              <DetailItem label="CEST" value={data.cest} />
              <DetailItem label="Origem" value={data.originCode} />
              <DetailItem
                label="Alíquota"
                value={data.taxRate != null ? `${data.taxRate}%` : null}
              />
            </DetailGrid>
          </Card>
          <Card className="p-5 sm:p-6">
            <h2 className="text-lg font-semibold">Logística</h2>
            <DetailGrid>
              <DetailItem label="Peso bruto" value={formatNumber(data.grossWeight)} />
              <DetailItem label="Peso líquido" value={formatNumber(data.netWeight)} />
              <DetailItem label="Comprimento" value={formatNumber(data.dimensionsLength)} />
              <DetailItem label="Largura" value={formatNumber(data.dimensionsWidth)} />
              <DetailItem label="Altura" value={formatNumber(data.dimensionsHeight)} />
            </DetailGrid>
          </Card>
          <Card className="p-5 sm:p-6">
            <h2 className="text-lg font-semibold">Observações</h2>
            <p className="mt-4 whitespace-pre-wrap text-sm text-muted">
              {data.notes ?? 'Nenhuma observação.'}
            </p>
            <div className="mt-5 border-t pt-4 text-xs text-muted">
              Criado em {formatDate(data.createdAt)} · Atualizado em {formatDate(data.updatedAt)}
            </div>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
