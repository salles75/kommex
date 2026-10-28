'use client';

import { IconArrowLeft, IconBan, IconCircleCheck } from '@tabler/icons-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useState } from 'react';

import { EmitReturnNote } from '@/components/fiscal/emit-return-note';
import { Button } from '@/components/ui/button';
import { ErrorState, InlineAlert, LoadingState } from '@/components/ui/feedback';
import { Modal } from '@/components/ui/modal';
import { Badge, Card, PageHeader } from '@/components/ui/page';
import { usePermission } from '@/lib/access';
import { apiFetch, normalizePurchaseReturn } from '@/lib/api';
import { formatCurrency, formatDate, formatNumber, humanizeStatus } from '@/lib/format';
import { useResource } from '@/lib/use-resource';

type ReturnAction = 'confirm' | 'cancel';

export default function PurchaseReturnDetailPage(): React.ReactNode {
  const { id } = useParams<{ id: string }>();
  const closeReturn = usePermission('returns.close');
  const router = useRouter();
  const [action, setAction] = useState<ReturnAction | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const loader = useCallback(
    async () =>
      normalizePurchaseReturn(await apiFetch(`purchases/returns/${encodeURIComponent(id)}`)),
    [id],
  );
  const { data, error, loading, reload } = useResource(loader, `purchases/returns/${id}`);
  const draft = data?.status === 'DRAFT';

  async function run() {
    if (!action) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      await apiFetch(`purchases/returns/${encodeURIComponent(id)}/${action}`, { method: 'POST' });
      setAction(null);
      reload();
      router.refresh();
    } catch (caught) {
      setSubmitError(
        caught instanceof Error ? caught.message : 'Não foi possível concluir a operação.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={data ? `Devolução ${data.number}` : 'Devolução de compra'}
        description="Confirmar tira a quantidade do depósito da compra. Sem saldo livre, a confirmação não segue."
        actions={
          <>
            <Button variant="secondary" asChild>
              <Link href="/devolucoes">
                <IconArrowLeft className="size-4" />
                Voltar
              </Link>
            </Button>
            {draft && closeReturn.allowed ? (
              <>
                <Button variant="danger" onClick={() => setAction('cancel')}>
                  <IconBan className="size-4" />
                  Cancelar
                </Button>
                <Button onClick={() => setAction('confirm')}>
                  <IconCircleCheck className="size-4" />
                  Confirmar
                </Button>
              </>
            ) : null}
          </>
        }
      />
      {loading ? <LoadingState label="Carregando devolução..." /> : null}
      {error ? <ErrorState message={error} onRetry={reload} /> : null}
      {data ? (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <Card>
            <div className="border-b p-5 sm:px-6">
              <h2 className="text-lg font-semibold">Itens</h2>
            </div>
            <div className="divide-y">
              {data.items.map((item) => (
                <div
                  key={item.productId}
                  className="grid gap-2 p-5 sm:grid-cols-[minmax(0,1fr)_6rem_8rem] sm:items-center sm:px-6"
                >
                  <div>
                    <p className="font-medium">{item.productName ?? item.productId}</p>
                    <p className="text-xs text-muted">{item.sku ?? 'SKU não informado'}</p>
                  </div>
                  <p className="tabular-nums">{formatNumber(item.quantity)}</p>
                  <p className="font-semibold sm:text-right">{formatCurrency(item.lineTotal)}</p>
                </div>
              ))}
            </div>
          </Card>
          <Card className="h-fit p-5 sm:p-6">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-semibold">Resumo</h2>
              <Badge
                tone={
                  data.status === 'CONFIRMED'
                    ? 'success'
                    : data.status === 'CANCELED'
                      ? 'danger'
                      : 'warning'
                }
              >
                {humanizeStatus(data.status)}
              </Badge>
            </div>
            <dl className="mt-5 space-y-4 text-sm">
              <div>
                <dt className="text-muted">Compra de origem</dt>
                <dd className="mt-1">
                  <Link
                    href={`/compras/${data.purchaseOrderId}`}
                    className="font-medium hover:text-primary"
                  >
                    Abrir compra
                  </Link>
                </dd>
              </div>
              <div>
                <dt className="text-muted">Depósito</dt>
                <dd className="mt-1 font-medium">{data.warehouseName ?? data.warehouseId}</dd>
              </div>
              <div>
                <dt className="text-muted">Criada em</dt>
                <dd className="mt-1">{formatDate(data.createdAt)}</dd>
              </div>
              <div className="border-t pt-4">
                <dt className="text-muted">Total</dt>
                <dd className="mt-1 text-2xl font-semibold">{formatCurrency(data.total)}</dd>
              </div>
            </dl>
            {data.status === 'CONFIRMED' ? (
              <EmitReturnNote
                purchaseReturnId={id}
                hint="A nota de devolução de compra é de saída e usa CFOP 5.202 no mesmo estado ou 6.202 para outro estado. Ela referencia a chave da NF-e do fornecedor."
              />
            ) : null}
          </Card>
        </div>
      ) : null}
      <Modal
        open={Boolean(action)}
        title={action === 'confirm' ? 'Confirmar devolução' : 'Cancelar rascunho'}
        description={
          action === 'confirm'
            ? 'A quantidade sai do depósito. Se estiver reservada em pedido, a confirmação não segue.'
            : 'O rascunho encerra e o estoque fica como está.'
        }
        onClose={() => setAction(null)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setAction(null)} disabled={submitting}>
              Voltar
            </Button>
            <Button
              variant={action === 'cancel' ? 'danger' : 'primary'}
              onClick={run}
              disabled={submitting}
            >
              {submitting
                ? 'Processando...'
                : action === 'confirm'
                  ? 'Confirmar'
                  : 'Cancelar rascunho'}
            </Button>
          </>
        }
      >
        {submitError ? <InlineAlert>{submitError}</InlineAlert> : null}
      </Modal>
    </div>
  );
}
