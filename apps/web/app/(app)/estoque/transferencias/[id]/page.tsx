'use client';

import { ArrowLeft, Ban, CheckCircle2 } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useState } from 'react';

import { Button } from '@/components/ui/button';
import { ErrorState, InlineAlert, LoadingState } from '@/components/ui/feedback';
import { Modal } from '@/components/ui/modal';
import { Badge, Card, PageHeader } from '@/components/ui/page';
import { apiFetch, normalizeTransfer } from '@/lib/api';
import { formatDate, formatNumber, humanizeStatus } from '@/lib/format';
import { useResource } from '@/lib/use-resource';

type TransferAction = 'complete' | 'cancel';

export default function TransferDetailPage(): React.ReactNode {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [action, setAction] = useState<TransferAction | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const loader = useCallback(
    async () => normalizeTransfer(await apiFetch(`inventory/transfers/${encodeURIComponent(id)}`)),
    [id],
  );
  const { data, error, loading, reload } = useResource(loader);
  const draft = data?.status === 'DRAFT';

  async function run() {
    if (!action) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      await apiFetch(`inventory/transfers/${encodeURIComponent(id)}/${action}`, { method: 'POST' });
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
        title={data ? `Transferência ${data.number}` : 'Transferência'}
        description={
          data
            ? `Criada em ${formatDate(data.createdAt)}`
            : 'Detalhes do movimento entre depósitos.'
        }
        actions={
          <>
            <Button variant="secondary" asChild>
              <Link href="/estoque/transferencias">
                <ArrowLeft className="size-4" />
                Voltar
              </Link>
            </Button>
            {draft ? (
              <>
                <Button variant="danger" onClick={() => setAction('cancel')}>
                  <Ban className="size-4" />
                  Cancelar
                </Button>
                <Button onClick={() => setAction('complete')}>
                  <CheckCircle2 className="size-4" />
                  Concluir
                </Button>
              </>
            ) : null}
          </>
        }
      />
      {loading ? <LoadingState label="Carregando transferência..." /> : null}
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
                  className="flex items-center justify-between gap-4 p-5 sm:px-6"
                >
                  <div>
                    <p className="font-medium">{item.productName ?? item.productId}</p>
                    <p className="text-xs text-muted">{item.sku ?? 'SKU não informado'}</p>
                  </div>
                  <p className="font-semibold tabular-nums">{formatNumber(item.quantity)}</p>
                </div>
              ))}
            </div>
          </Card>
          <Card className="h-fit p-5 sm:p-6">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-semibold">Resumo</h2>
              <Badge
                tone={
                  data.status === 'COMPLETED'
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
                <dt className="text-muted">Origem</dt>
                <dd className="mt-1 font-medium">
                  {data.fromWarehouseName ?? data.fromWarehouseId}
                </dd>
              </div>
              <div>
                <dt className="text-muted">Destino</dt>
                <dd className="mt-1 font-medium">{data.toWarehouseName ?? data.toWarehouseId}</dd>
              </div>
              {data.notes ? (
                <div>
                  <dt className="text-muted">Observações</dt>
                  <dd className="mt-1 whitespace-pre-wrap">{data.notes}</dd>
                </div>
              ) : null}
            </dl>
          </Card>
        </div>
      ) : null}
      <Modal
        open={Boolean(action)}
        title={action === 'complete' ? 'Concluir transferência' : 'Cancelar transferência'}
        description={
          action === 'complete'
            ? 'O saldo disponível da origem será transferido para o destino em uma única transação.'
            : 'O rascunho será encerrado sem movimentar estoque.'
        }
        onClose={() => setAction(null)}
      >
        {submitError ? <InlineAlert>{submitError}</InlineAlert> : null}
        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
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
              : action === 'complete'
                ? 'Concluir'
                : 'Cancelar rascunho'}
          </Button>
        </div>
      </Modal>
    </div>
  );
}
