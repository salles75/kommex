'use client';

import { ArrowLeft, Ban, CheckCircle2, ShoppingCart, Undo2 } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useState } from 'react';

import { Button } from '@/components/ui/button';
import { ErrorState, InlineAlert, LoadingState } from '@/components/ui/feedback';
import { Modal } from '@/components/ui/modal';
import { Badge, Card, PageHeader } from '@/components/ui/page';
import { apiFetch, normalizeOrder } from '@/lib/api';
import { formatCurrency, formatDate, humanizeStatus } from '@/lib/format';
import { useResource } from '@/lib/use-resource';

export default function SaleDetailPage(): React.ReactNode {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const loader = useCallback(
    async () => normalizeOrder(await apiFetch(`sales/orders/${encodeURIComponent(id)}`)),
    [id],
  );
  const { data, error, loading, reload } = useResource(loader);
  const confirmable = data ? ['DRAFT', 'PENDING'].includes(data.status.toUpperCase()) : false;
  const returnable = data ? data.status.toUpperCase() === 'CONFIRMED' : false;

  async function cancel() {
    setSubmitting(true);
    setSubmitError(null);
    try {
      await apiFetch(`sales/orders/${encodeURIComponent(id)}/cancel`, { method: 'POST' });
      setCancelOpen(false);
      reload();
      router.refresh();
    } catch (caught) {
      setSubmitError(
        caught instanceof Error ? caught.message : 'Não foi possível cancelar a venda.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function confirm() {
    setSubmitting(true);
    setSubmitError(null);
    try {
      await apiFetch(`sales/orders/${encodeURIComponent(id)}/confirm`, { method: 'POST' });
      setConfirmOpen(false);
      reload();
      router.refresh();
    } catch (caught) {
      setSubmitError(
        caught instanceof Error ? caught.message : 'Não foi possível confirmar a venda.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={data ? `Venda #${data.number}` : 'Detalhes da venda'}
        description={
          data ? `Criada em ${formatDate(data.createdAt)}` : 'Consulte itens, valores e situação.'
        }
        actions={
          <>
            <Button variant="secondary" asChild>
              <Link href="/vendas">
                <ArrowLeft className="size-4" />
                Voltar
              </Link>
            </Button>
            {confirmable ? (
              <>
                <Button variant="danger" onClick={() => setCancelOpen(true)}>
                  <Ban className="size-4" />
                  Cancelar rascunho
                </Button>
                <Button onClick={() => setConfirmOpen(true)}>
                  <CheckCircle2 className="size-4" />
                  Confirmar venda
                </Button>
              </>
            ) : null}
            {returnable ? (
              <Button asChild>
                <Link href="/devolucoes/nova">
                  <Undo2 className="size-4" />
                  Devolver
                </Link>
              </Button>
            ) : null}
          </>
        }
      />
      {loading ? <LoadingState label="Carregando venda..." /> : null}
      {error ? <ErrorState message={error} onRetry={reload} /> : null}
      {data ? (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <Card>
            <div className="border-b p-5 sm:px-6">
              <h2 className="text-lg font-semibold">Itens da venda</h2>
              <p className="mt-1 text-sm text-muted">
                {data.items.length} {data.items.length === 1 ? 'item' : 'itens'}
              </p>
            </div>
            {data.items.length ? (
              <div className="divide-y">
                {data.items.map((item, index) => (
                  <div
                    key={`${item.productId}-${index}`}
                    className="grid gap-2 p-5 sm:grid-cols-[minmax(0,1fr)_7rem_9rem_9rem] sm:items-center sm:px-6"
                  >
                    <div>
                      <p className="font-medium">{item.productName}</p>
                      <p className="text-xs text-muted">{item.productId}</p>
                    </div>
                    <div>
                      <p className="text-xs text-muted sm:hidden">Quantidade</p>
                      <p className="tabular-nums">{item.quantity}</p>
                    </div>
                    <div>
                      <p className="text-xs text-muted sm:hidden">Unitário</p>
                      <p>{formatCurrency(item.unitPrice)}</p>
                    </div>
                    <div className="sm:text-right">
                      <p className="text-xs text-muted sm:hidden">Subtotal</p>
                      <p className="font-semibold">{formatCurrency(item.lineTotal)}</p>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="p-6 text-sm text-muted">A API não retornou os itens desta venda.</p>
            )}
          </Card>
          <div className="space-y-6">
            <Card className="p-5 sm:p-6">
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-semibold">Resumo</h2>
                <Badge
                  tone={
                    data.status.toUpperCase() === 'CONFIRMED'
                      ? 'success'
                      : data.status.toUpperCase() === 'CANCELED'
                        ? 'danger'
                        : 'warning'
                  }
                >
                  {humanizeStatus(data.status)}
                </Badge>
              </div>
              <dl className="mt-5 space-y-4 text-sm">
                <div>
                  <dt className="text-muted">Cliente</dt>
                  <dd className="mt-1 font-medium">{data.customerName ?? 'Não informado'}</dd>
                </div>
                <div>
                  <dt className="text-muted">Lista de preço</dt>
                  <dd className="mt-1 font-medium">{data.priceListName ?? 'Preço do cadastro'}</dd>
                </div>
                {data.reserved ? (
                  <div>
                    <dt className="text-muted">Estoque</dt>
                    <dd className="mt-1 font-medium">Quantidade reservada neste rascunho</dd>
                  </div>
                ) : null}
                <div className="border-t pt-4">
                  <dt className="text-muted">Total confirmado pela API</dt>
                  <dd className="mt-1 text-2xl font-semibold">{formatCurrency(data.total)}</dd>
                </div>
              </dl>
            </Card>
          </div>
        </div>
      ) : null}
      <Modal
        open={confirmOpen}
        title="Confirmar venda"
        description="A confirmação pode baixar o estoque e utiliza os valores validados pela API."
        onClose={() => setConfirmOpen(false)}
      >
        {submitError ? <InlineAlert>{submitError}</InlineAlert> : null}
        <div className="rounded-lg bg-surface-subtle p-4">
          <ShoppingCart className="size-5 text-primary" />
          <p className="mt-3 font-semibold">Venda #{data?.number}</p>
          <p className="mt-1 text-sm text-muted">{data?.customerName ?? 'Cliente não informado'}</p>
          <p className="mt-3 text-lg font-semibold">{formatCurrency(data?.total ?? null)}</p>
        </div>
        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={() => setConfirmOpen(false)} disabled={submitting}>
            Cancelar
          </Button>
          <Button onClick={confirm} disabled={submitting}>
            {submitting ? 'Confirmando...' : 'Confirmar venda'}
          </Button>
        </div>
      </Modal>
      <Modal
        open={cancelOpen}
        title="Cancelar rascunho"
        description="O cancelamento libera a reserva de estoque e encerra esta venda."
        onClose={() => setCancelOpen(false)}
      >
        {submitError ? <InlineAlert>{submitError}</InlineAlert> : null}
        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={() => setCancelOpen(false)} disabled={submitting}>
            Voltar
          </Button>
          <Button variant="danger" onClick={cancel} disabled={submitting}>
            {submitting ? 'Cancelando...' : 'Cancelar rascunho'}
          </Button>
        </div>
      </Modal>
    </div>
  );
}
