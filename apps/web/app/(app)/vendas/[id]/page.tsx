'use client';

import { IconArrowLeft, IconBan, IconCircleCheck, IconPrinter, IconShoppingCart, IconArrowBackUp, IconPencil } from '@tabler/icons-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useState } from 'react';

import { IssueSaleNote, saleFiscalScenario } from '@/components/fiscal/issue-sale-note';
import { Button } from '@/components/ui/button';
import { ErrorState, InlineAlert, LoadingState } from '@/components/ui/feedback';
import { Modal } from '@/components/ui/modal';
import { Badge, Card } from '@/components/ui/page';
import { usePermission } from '@/lib/access';
import { ApiError, apiFetch, normalizeOrder } from '@/lib/api';
import { downloadBase64 } from '@/lib/download';
import { formatCurrency, formatDate, humanizeStatus } from '@/lib/format';
import { fiscalResource, loadFiscalDocuments } from '@/lib/screen-data';
import { useResource } from '@/lib/use-resource';

export default function SaleDetailPage(): React.ReactNode {
  const { id } = useParams<{ id: string }>();
  const cancelSale = usePermission('sales.cancel');
  const router = useRouter();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [pdfId, setPdfId] = useState<string | null>(null);
  const loader = useCallback(
    async () => normalizeOrder(await apiFetch(`sales/orders/${encodeURIComponent(id)}`)),
    [id],
  );
  const { data, error, loading, reload } = useResource(loader, `sales/orders/${id}`);
  const documentsLoader = useCallback(() => loadFiscalDocuments(), []);
  const documents = useResource(documentsLoader, fiscalResource);
  const issued = (documents.data ?? []).filter(
    (document) =>
      document.salesOrderId === id &&
      document.status !== 'CANCELED' &&
      document.status !== 'REJECTED',
  );
  const nfce = issued.find((document) => document.kind === 'NFCE' && document.status === 'AUTHORIZED');
  const nfe = issued.find(
    (document) =>
      document.kind === 'NFE' &&
      document.status === 'AUTHORIZED' &&
      document.purpose !== 'PURCHASE_ENTRY',
  );
  const confirmable = data ? ['DRAFT', 'PENDING'].includes(data.status.toUpperCase()) : false;
  const returnable = data
    ? ['CONFIRMED', 'PICKING', 'SHIPPED'].includes(data.status.toUpperCase())
    : false;
  const voidable =
    data?.channel === 'COUNTER' &&
    data.status.toUpperCase() === 'CONFIRMED' &&
    !['AUTHORIZED', 'PARTIAL'].includes((data.fiscalStatus ?? 'NONE').toUpperCase());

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

  async function downloadNote(documentId: string) {
    setPdfId(documentId);
    setSubmitError(null);
    try {
      const file = await apiFetch<{ fileName: string; contentBase64: string }>(
        `fiscal/documents/${encodeURIComponent(documentId)}/danfe`,
      );
      downloadBase64(file.fileName, file.contentBase64, 'application/pdf');
    } catch (caught) {
      setSubmitError(caught instanceof ApiError ? caught.message : 'Não foi possível baixar o PDF.');
    } finally {
      setPdfId(null);
    }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_16.5rem] lg:items-start">
      <div className="space-y-4">
        {loading ? <LoadingState label="Carregando venda..." /> : null}
        {error ? <ErrorState message={error} onRetry={reload} /> : null}
        {data ? (
          <>
            <Card className="p-5 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">Pedido de venda</p>
                  <h1 className="mt-1 text-2xl font-semibold tracking-[-0.03em]">Nº {data.number}</h1>
                  <p className="mt-1 text-sm text-muted">
                    {data.customerName ?? 'Cliente não informado'} · {formatDate(data.createdAt)}
                  </p>
                </div>
                <div className="text-left sm:text-right">
                  <Badge
                    tone={
                      data.status.toUpperCase() === 'CONFIRMED'
                        ? 'success'
                        : data.status.toUpperCase() === 'CANCELED'
                          ? 'danger'
                          : 'warning'
                    }
                  >
                    {data.status.toUpperCase() === 'PICKING' ? 'Separando' : humanizeStatus(data.status)}
                  </Badge>
                  <p className="mt-2 text-2xl font-semibold tracking-tight">{formatCurrency(data.total)}</p>
                </div>
              </div>
              <dl className="mt-5 grid gap-4 border-t pt-4 text-sm sm:grid-cols-3">
                <div>
                  <dt className="text-muted">Depósito</dt>
                  <dd className="mt-1 font-medium">{data.warehouseName ?? 'Não informado'}</dd>
                </div>
                <div>
                  <dt className="text-muted">Lista de preço</dt>
                  <dd className="mt-1 font-medium">{data.priceListName ?? 'Preço do cadastro'}</dd>
                </div>
                <div>
                  <dt className="text-muted">Estoque</dt>
                  <dd className="mt-1 font-medium">
                    {data.reserved ? 'Quantidade reservada' : 'Sem reserva neste pedido'}
                  </dd>
                </div>
              </dl>
            </Card>
            <Card>
              <div className="border-b px-5 py-4 sm:px-6">
                <h2 className="font-semibold">Itens da venda</h2>
                <p className="mt-1 text-sm text-muted">
                  {data.items.length} {data.items.length === 1 ? 'item' : 'itens'}
                </p>
              </div>
              {data.items.length ? (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] text-left text-sm">
                    <thead className="bg-surface-subtle text-xs uppercase tracking-wide text-muted">
                      <tr>
                        <th className="px-5 py-2 font-semibold sm:px-6">Produto</th>
                        <th className="px-3 py-2 font-semibold">Quantidade</th>
                        <th className="px-3 py-2 font-semibold">Unitário</th>
                        <th className="px-5 py-2 text-right font-semibold sm:px-6">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {data.items.map((item, index) => (
                        <tr key={`${item.productId}-${index}`}>
                          <td className="px-5 py-3 font-medium sm:px-6">{item.productName}</td>
                          <td className="px-3 py-3 tabular-nums">{item.quantity}</td>
                          <td className="px-3 py-3">{formatCurrency(item.unitPrice)}</td>
                          <td className="px-5 py-3 text-right font-semibold sm:px-6">
                            {formatCurrency(item.lineTotal)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="p-6 text-sm text-muted">Esta venda não tem itens.</p>
              )}
            </Card>
          </>
        ) : null}
      </div>
      <aside className="rounded-2xl border border-border bg-surface p-3 shadow-card lg:sticky lg:top-24">
        <p className="px-2 pb-2 text-xs font-semibold uppercase tracking-[0.14em] text-muted">Ações</p>
        <div className="flex flex-col gap-1">
          <RailAction href="/vendas" icon={IconArrowLeft} label="Voltar aos pedidos" />
          {data?.status.toUpperCase() === 'DRAFT' ? (
            <RailAction href={`/vendas/${data.id}/editar`} icon={IconPencil} label="Editar pedido" />
          ) : null}
          {confirmable && data?.channel !== 'COUNTER' ? (
            <Button className="w-full justify-start" onClick={() => setConfirmOpen(true)}>
              <IconCircleCheck className="size-5" />
              Confirmar venda
            </Button>
          ) : null}
          {data?.status.toUpperCase() === 'DRAFT' && data.channel === 'COUNTER' ? (
            <RailAction href="/caixa" icon={IconCircleCheck} label="Receber no caixa" />
          ) : null}
          {data && ['CONFIRMED', 'PICKING', 'SHIPPED'].includes(data.status.toUpperCase()) ? (
            <div className="space-y-2 px-2 py-2">
              {nfce?.status === 'AUTHORIZED' || nfe?.status === 'AUTHORIZED' ? (
                <InlineAlert tone="danger">
                  A nota desta venda já foi emitida. Por isso uma nova emissão não segue. Use Imprimir
                  NFC-e ou Imprimir NF-e para abrir a nota.
                </InlineAlert>
              ) : null}
              {data.channel !== 'COUNTER' ? (
                <p className="text-xs text-muted">
                  Pedido → Confirmação → {saleFiscalScenario(data).kind === 'NFE' ? 'NF-e' : 'NFC-e'} → Despacho
                </p>
              ) : null}
              <IssueSaleNote
                salesOrderId={data.id}
                kind={saleFiscalScenario(data).kind}
                reason={saleFiscalScenario(data).reason}
              />
            </div>
          ) : null}
          {data ? (
            <>
              <RailAction href={`/imprimir/venda/${data.id}?kind=RECEIPT`} icon={IconPrinter} label="Nota para pagamento" />
              <NoteFileAction
                label="Baixar PDF NF-e"
                documentId={nfe?.id}
                busy={pdfId === nfe?.id}
                onDownload={(noteId) => void downloadNote(noteId)}
              />
              <NoteFileAction
                label="Baixar PDF NFC-e"
                documentId={nfce?.id}
                busy={pdfId === nfce?.id}
                onDownload={(noteId) => void downloadNote(noteId)}
              />
              <NoteFileAction label="Imprimir NF-e" documentId={nfe?.id} href={nfe ? `/imprimir/fiscal/${nfe.id}` : undefined} />
              <NoteFileAction label="Imprimir NFC-e" documentId={nfce?.id} href={nfce ? `/imprimir/fiscal/${nfce.id}` : undefined} />
            </>
          ) : null}
          {returnable ? (
            <RailAction href="/devolucoes/nova" icon={IconArrowBackUp} label="Devolver" />
          ) : null}
          {(confirmable || voidable) && cancelSale.allowed ? (
            <Button
              variant="ghost"
              className="w-full justify-start text-danger hover:bg-danger-soft hover:text-danger"
              onClick={() => setCancelOpen(true)}
            >
              <IconBan className="size-5" />
              {voidable ? 'Cancelar venda' : 'Cancelar rascunho'}
            </Button>
          ) : null}
        </div>
      </aside>
      <Modal
        open={confirmOpen}
        title="Confirmar venda"
        description="A confirmação pode baixar o estoque e usa os valores já conferidos."
        onClose={() => setConfirmOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmOpen(false)} disabled={submitting}>
              Cancelar
            </Button>
            <Button onClick={confirm} disabled={submitting}>
              {submitting ? 'Confirmando...' : 'Confirmar venda'}
            </Button>
          </>
        }
      >
        {submitError ? <InlineAlert>{submitError}</InlineAlert> : null}
        <div className="rounded-lg bg-surface-subtle p-4">
          <IconShoppingCart className="size-5 text-primary" />
          <p className="mt-3 font-semibold">Venda #{data?.number}</p>
          <p className="mt-1 text-sm text-muted">{data?.customerName ?? 'Cliente não informado'}</p>
          <p className="mt-3 text-lg font-semibold">{formatCurrency(data?.total ?? null)}</p>
        </div>
      </Modal>
      <Modal
        open={cancelOpen}
        title={voidable ? 'Cancelar venda' : 'Cancelar rascunho'}
        description={
          voidable
            ? 'O cancelamento devolve o estoque, estorna o caixa aberto e cancela os títulos em aberto.'
            : 'O cancelamento libera a reserva de estoque e encerra esta venda.'
        }
        onClose={() => setCancelOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setCancelOpen(false)} disabled={submitting}>
              Voltar
            </Button>
            <Button variant="danger" onClick={cancel} disabled={submitting}>
              {submitting ? 'Cancelando...' : voidable ? 'Cancelar venda' : 'Cancelar rascunho'}
            </Button>
          </>
        }
      >
        {submitError ? <InlineAlert>{submitError}</InlineAlert> : null}
      </Modal>
    </div>
  );
}

function NoteFileAction({
  label,
  documentId,
  href,
  busy,
  onDownload,
}: {
  label: string;
  documentId?: string;
  href?: string;
  busy?: boolean;
  onDownload?: (id: string) => void;
}): React.ReactNode {
  if (href && documentId) {
    return <RailAction href={href} icon={IconPrinter} label={label} />;
  }
  return (
    <Button
      type="button"
      variant="ghost"
      className="w-full justify-start"
      disabled={!documentId || busy}
      title={documentId ? undefined : 'Esta nota ainda não foi emitida.'}
      onClick={() => documentId && onDownload?.(documentId)}
    >
      {busy ? 'Gerando PDF...' : label}
    </Button>
  );
}

function RailAction({
  href,
  icon: Icon,
  label,
}: {
  href: string;
  icon: typeof IconArrowLeft;
  label: string;
}): React.ReactNode {
  return (
    <Link
      href={href}
      className="flex min-h-11 items-center gap-3 rounded-full px-3 text-sm font-semibold text-foreground hover:bg-surface-subtle"
    >
      <Icon className="size-5 text-muted" />
      {label}
    </Link>
  );
}
