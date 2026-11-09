'use client';

import { IconArrowLeft, IconBan, IconCircleCheck } from '@tabler/icons-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useState } from 'react';

import { EmitReturnNote } from '@/components/fiscal/emit-return-note';
import { ReturnItemsCard, ReturnSummaryCard } from '@/components/returns/return-view';
import { Button } from '@/components/ui/button';
import { ErrorState, InlineAlert, LoadingState } from '@/components/ui/feedback';
import { Modal } from '@/components/ui/modal';
import { PageHeader } from '@/components/ui/page';
import { usePermission } from '@/lib/access';
import { apiFetch, normalizePurchaseReturn } from '@/lib/api';
import { useResource } from '@/lib/use-resource';
import { describeFailure } from '@/lib/failure';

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
        describeFailure(caught, 'Não foi possível concluir a operação.',)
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
          <Button variant="secondary" asChild>
            <Link href="/devolucoes">
              <IconArrowLeft className="size-4" />
              Voltar
            </Link>
          </Button>
        }
      />
      {loading ? <LoadingState label="Carregando devolução..." /> : null}
      {error ? <ErrorState message={error} onRetry={reload} /> : null}
      {data ? (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <ReturnItemsCard items={data.items} />
          <ReturnSummaryCard
            status={data.status}
            originLabel="Compra de origem"
            origin={
              <Link href={`/compras/${data.purchaseOrderId}`} className="hover:text-primary">
                Abrir compra
              </Link>
            }
            warehouse={data.warehouseName ?? data.warehouseId}
            createdAt={data.createdAt}
            total={data.total}
            hint="A nota de devolução de compra é de saída e usa CFOP 5.202 no mesmo estado ou 6.202 para outro estado. Ela referencia a chave da NF-e do fornecedor."
            actions={
              draft && closeReturn.allowed ? (
                <div className="flex flex-col gap-2">
                  <Button onClick={() => setAction('confirm')}>
                    <IconCircleCheck className="size-4" />
                    Confirmar
                  </Button>
                  <Button variant="danger" onClick={() => setAction('cancel')}>
                    <IconBan className="size-4" />
                    Cancelar
                  </Button>
                </div>
              ) : data.status === 'CONFIRMED' ? (
                <EmitReturnNote purchaseReturnId={id} hint="" />
              ) : null
            }
          />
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
