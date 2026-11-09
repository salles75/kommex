'use client';

import {
  IconArrowLeft,
  IconBan,
  IconCircleCheck,
  IconCircleDot,
  IconPackageExport,
  IconBasket,
  IconPencil,
} from '@tabler/icons-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useState } from 'react';

import { Button } from '@/components/ui/button';
import { ErrorState, InlineAlert, LoadingState } from '@/components/ui/feedback';
import { Modal } from '@/components/ui/modal';
import { Badge, Card, PageHeader } from '@/components/ui/page';
import { usePermission } from '@/lib/access';
import { createIdempotencyKey } from '@/lib/idempotency';
import { apiFetch, normalizePurchaseOrder } from '@/lib/api';
import { formatCurrency, formatDate, humanizeStatus } from '@/lib/format';
import type { PurchaseOrderView } from '@/lib/types';
import { useResource } from '@/lib/use-resource';
import { describeFailure } from '@/lib/failure';

type PurchaseAction = 'approve' | 'receive' | 'cancel';

const actionContent: Record<
  PurchaseAction,
  { title: string; description: string; confirm: string; pending: string }
> = {
  approve: {
    title: 'Aprovar compra',
    description: 'A aprovação confirma o pedido para a próxima etapa, sem receber o estoque.',
    confirm: 'Aprovar pedido',
    pending: 'Aprovando...',
  },
  receive: {
    title: 'Dar entrada com a nota',
    description:
      'Registra a mercadoria pela nota do fornecedor e soma o estoque. A nota de entrada da empresa é gerada depois, nesta mesma compra.',
    confirm: 'Dar entrada',
    pending: 'Registrando entrada...',
  },
  cancel: {
    title: 'Cancelar compra',
    description: 'O cancelamento encerra este pedido. Confirme somente se ele não deve prosseguir.',
    confirm: 'Cancelar pedido',
    pending: 'Cancelando...',
  },
};

export default function PurchaseDetailPage(): React.ReactNode {
  const { id } = useParams<{ id: string }>();
  const purchaseStatus = usePermission('purchases.status');
  const issueFiscal = usePermission('fiscal.issue');
  const router = useRouter();
  const [action, setAction] = useState<PurchaseAction | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [entryId, setEntryId] = useState<string | null>(null);
  const [entryBusy, setEntryBusy] = useState(false);
  const loader = useCallback(
    async () =>
      normalizePurchaseOrder(await apiFetch(`purchases/orders/${encodeURIComponent(id)}`)),
    [id],
  );
  const { data, error, loading, reload } = useResource(loader, `purchases/orders/${id}`);

  function closeModal() {
    if (submitting) return;
    setAction(null);
    setSubmitError(null);
  }

  async function runAction() {
    if (!action) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      await apiFetch(`purchases/orders/${encodeURIComponent(id)}/${action}`, { method: 'POST' });
      setAction(null);
      reload();
      router.refresh();
    } catch (caught) {
      setSubmitError(
        describeFailure(caught, 'Não foi possível atualizar esta compra.',)
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={data ? `Compra #${data.number}` : 'Detalhes da compra'}
        description={
          data ? `Criada em ${formatDate(data.createdAt)}` : 'Consulte itens, valores e situação.'
        }
        actions={
          <>
            <Button variant="secondary" asChild>
              <Link href="/compras">
                <IconArrowLeft className="size-4" />
                Voltar
              </Link>
            </Button>
            {data?.status === 'DRAFT' ? (
              <Button variant="secondary" asChild>
                <Link href={`/compras/${data.id}/editar`}>
                  <IconPencil className="size-4" />
                  Editar
                </Link>
              </Button>
            ) : null}
            {data?.status === 'DRAFT' && purchaseStatus.allowed ? (
              <Button onClick={() => setAction('approve')}>
                <IconCircleCheck className="size-4" />
                Aprovar
              </Button>
            ) : null}
            {data?.status === 'APPROVED' && purchaseStatus.allowed ? (
              <Button onClick={() => setAction('receive')}>
                <IconPackageExport className="size-4" />
                Dar entrada com a nota
              </Button>
            ) : null}
            {data?.status === 'RECEIVED' && issueFiscal.allowed ? (
              <Button
                disabled={entryBusy}
                onClick={() => {
                  setEntryBusy(true);
                  setSubmitError(null);
                  void apiFetch<{ id: string }>(`purchases/orders/${encodeURIComponent(id)}/entry-note`, {
                    method: 'POST',
                    body: JSON.stringify({ idempotencyKey: createIdempotencyKey() }),
                  })
                    .then((document) => {
                      setEntryId(document.id);
                      window.open(`/imprimir/fiscal/${document.id}`, '_blank', 'noopener');
                    })
                    .catch((caught: unknown) => {
                      setSubmitError(
                        describeFailure(caught, 'Não foi possível gerar a nota de entrada.',)
                      );
                    })
                    .finally(() => setEntryBusy(false));
                }}
              >
                {entryBusy ? 'Gerando nota...' : 'Gerar nota de entrada'}
              </Button>
            ) : null}
            {data && purchaseStatus.allowed && ['DRAFT', 'APPROVED'].includes(data.status) ? (
              <Button variant="danger" onClick={() => setAction('cancel')}>
                <IconBan className="size-4" />
                Cancelar
              </Button>
            ) : null}
          </>
        }
      />

      {submitError && !action ? <InlineAlert tone="danger">{submitError}</InlineAlert> : null}
      {entryId ? (
        <InlineAlert tone="success">
          Nota de entrada gerada. A impressão abriu em outra aba.
        </InlineAlert>
      ) : null}
      {data?.nfeNumber ? (
        <p className="text-sm text-muted">Nota do fornecedor nº {data.nfeNumber}. A entrada no estoque usa essa nota; a nota da empresa sai no passo seguinte.</p>
      ) : null}
      {loading ? <LoadingState label="Carregando compra..." /> : null}
      {error ? <ErrorState message={error} onRetry={reload} /> : null}
      {data ? (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="min-w-0 space-y-6">
            <Card>
              <div className="border-b p-5 sm:px-6">
                <h2 className="text-lg font-semibold">Itens da compra</h2>
                <p className="mt-1 text-sm text-muted">
                  {data.items.length} {data.items.length === 1 ? 'item' : 'itens'}
                </p>
              </div>
              {data.items.length ? (
                <div className="divide-y">
                  {data.items.map((item, index) => (
                    <div
                      key={item.id ?? `${item.productId}-${index}`}
                      className="grid gap-3 p-5 sm:grid-cols-[minmax(0,1fr)_7rem_9rem_9rem] sm:items-center sm:px-6"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium">
                          {item.productName ?? item.productSku ?? item.productId}
                        </p>
                        {item.productName && item.productSku ? (
                          <p className="text-xs text-muted">SKU {item.productSku}</p>
                        ) : null}
                        {item.lotCode || item.expiresOn ? (
                          <p className="text-xs text-muted">
                            {item.lotCode ? `Lote ${item.lotCode}` : 'Sem lote'}
                            {item.expiresOn ? ` · validade ${item.expiresOn}` : ''}
                          </p>
                        ) : null}
                      </div>
                      <div>
                        <p className="text-xs text-muted sm:hidden">Quantidade</p>
                        <p className="tabular-nums">{item.quantity}</p>
                      </div>
                      <div>
                        <p className="text-xs text-muted sm:hidden">Custo unitário</p>
                        <p>{formatCurrency(item.unitCost)}</p>
                      </div>
                      <div className="sm:text-right">
                        <p className="text-xs text-muted sm:hidden">Subtotal</p>
                        <p className="font-semibold">{formatCurrency(item.lineTotal)}</p>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="p-6 text-sm text-muted">Esta compra não tem itens.</p>
              )}
            </Card>

            <Card className="p-5 sm:p-6">
              <h2 className="text-lg font-semibold">Observações</h2>
              <p className="mt-4 whitespace-pre-wrap text-sm text-muted">
                {data.notes ?? 'Nenhuma observação.'}
              </p>
            </Card>
          </div>

          <div className="space-y-6">
            <Card className="p-5 sm:p-6">
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-semibold">Resumo</h2>
                <Badge tone={statusTone(data.status)}>{humanizeStatus(data.status)}</Badge>
              </div>
              <dl className="mt-5 space-y-4 text-sm">
                <div>
                  <dt className="text-muted">Fornecedor</dt>
                  <dd className="mt-1 font-medium">{data.supplierName ?? data.supplierId}</dd>
                </div>
                <div>
                  <dt className="text-muted">Depósito</dt>
                  <dd className="mt-1 font-medium">{data.warehouseName ?? data.warehouseId}</dd>
                </div>
                {data.nfeAccessKey ? (
                  <div>
                    <dt className="text-muted">NF-e</dt>
                    <dd className="mt-1 font-medium">
                      {data.nfeNumber ? `${data.nfeNumber}/${data.nfeSeries ?? ''}` : 'Importada'}
                    </dd>
                    <dd className="mt-1 break-all font-mono text-xs text-muted">
                      {data.nfeAccessKey}
                    </dd>
                  </div>
                ) : null}
                <div className="border-t pt-4">
                  <dt className="text-muted">Total</dt>
                  <dd className="mt-1 text-2xl font-semibold">{formatCurrency(data.total)}</dd>
                </div>
              </dl>
            </Card>

            <PurchaseTimeline order={data} />
          </div>
        </div>
      ) : null}

      <Modal
        open={Boolean(action)}
        title={action ? actionContent[action].title : 'Atualizar compra'}
        description={action ? actionContent[action].description : undefined}
        onClose={closeModal}
        footer={
          <>
            <Button variant="secondary" onClick={closeModal} disabled={submitting}>
              Voltar
            </Button>
            <Button
              variant={action === 'cancel' ? 'danger' : 'primary'}
              onClick={runAction}
              disabled={submitting}
            >
              {submitting
                ? action
                  ? actionContent[action].pending
                  : 'Processando...'
                : action
                  ? actionContent[action].confirm
                  : 'Confirmar'}
            </Button>
          </>
        }
      >
        {submitError ? <InlineAlert>{submitError}</InlineAlert> : null}
        <div className="rounded-lg bg-surface-subtle p-4">
          <IconBasket className="size-5 text-primary" aria-hidden="true" />
          <p className="mt-3 font-semibold">Compra #{data?.number}</p>
          <p className="mt-1 text-sm text-muted">
            {data?.supplierName ?? data?.supplierId ?? 'Fornecedor não informado'}
          </p>
          <p className="mt-3 text-lg font-semibold">{formatCurrency(data?.total ?? null)}</p>
        </div>
      </Modal>
    </div>
  );
}

function PurchaseTimeline({ order }: { order: PurchaseOrderView }): React.ReactNode {
  const events = [
    { label: 'Pedido criado', date: order.createdAt },
    ...(order.approvedAt ? [{ label: 'Pedido aprovado', date: order.approvedAt }] : []),
    ...(order.receivedAt ? [{ label: 'Recebimento integral', date: order.receivedAt }] : []),
    ...(order.canceledAt ? [{ label: 'Pedido cancelado', date: order.canceledAt }] : []),
  ];

  return (
    <Card className="p-5 sm:p-6">
      <h2 className="font-semibold">Linha do tempo</h2>
      <ol className="mt-5 space-y-4">
        {events.map((event) => (
          <li key={`${event.label}-${event.date}`} className="flex gap-3">
            <IconCircleDot className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            <div>
              <p className="text-sm font-medium">{event.label}</p>
              <p className="mt-0.5 text-xs text-muted">{formatDate(event.date)}</p>
            </div>
          </li>
        ))}
      </ol>
      <p className="mt-5 border-t pt-4 text-xs text-muted">
        Situação atual: {humanizeStatus(order.status)} · Atualizado em {formatDate(order.updatedAt)}
      </p>
    </Card>
  );
}

function statusTone(
  status: PurchaseOrderView['status'],
): 'neutral' | 'success' | 'warning' | 'danger' {
  if (status === 'RECEIVED') return 'success';
  if (status === 'CANCELED') return 'danger';
  return 'warning';
}
