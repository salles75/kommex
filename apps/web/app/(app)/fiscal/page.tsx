'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { ErrorState, InlineAlert, LoadingState } from '@/components/ui/feedback';
import { Field, Input, Select } from '@/components/ui/fields';
import { PageHeader } from '@/components/ui/page';
import { usePermission } from '@/lib/access';
import { ApiError, apiFetch } from '@/lib/api';
import { downloadBase64 } from '@/lib/download';
import { formatCurrency, humanizeStatus } from '@/lib/format';
import {
  fiscalResource,
  loadFiscalDocuments,
  loadSales,
  salesResource,
  type FiscalDocument,
} from '@/lib/screen-data';
import type { OrderView } from '@/lib/types';
import { useResource } from '@/lib/use-resource';

const INVOICEABLE = new Set(['CONFIRMED', 'PICKING', 'SHIPPED']);

export default function FiscalPage(): React.ReactNode {
  const documentsLoader = useCallback(() => loadFiscalDocuments(), []);
  const ordersLoader = useCallback(() => loadSales(), []);
  const issuePermission = usePermission('fiscal.issue');
  const cancelPermission = usePermission('fiscal.cancel');
  const documentsState = useResource(documentsLoader, fiscalResource);
  const ordersState = useResource(ordersLoader, salesResource);
  const documents = documentsState.data ?? [];
  const orders = ordersState.data ?? [];
  const [failure, setFailure] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [salesOrderId, setSalesOrderId] = useState('');
  const [kind, setKind] = useState<'NFCE' | 'NFE'>('NFCE');
  const [pdfId, setPdfId] = useState<string | null>(null);
  const [mirroring, setMirroring] = useState(false);
  const [mirrorGaps, setMirrorGaps] = useState<string[] | null>(null);
  const requestedOrder = useSearchParams().get('pedido');
  const appliedOrder = useRef<string | null>(null);

  useEffect(() => {
    if (!requestedOrder || appliedOrder.current === requestedOrder || !ordersState.data) return;
    const order = orders.find((item) => item.id === requestedOrder);
    if (!order || !INVOICEABLE.has(order.status)) return;
    appliedOrder.current = requestedOrder;
    setSalesOrderId(order.id);
  }, [requestedOrder, orders, ordersState.data]);

  async function downloadDanfe(documentId: string) {
    setPdfId(documentId);
    setFailure(null);
    try {
      const file = await apiFetch<{ fileName: string; contentBase64: string }>(
        `fiscal/documents/${documentId}/danfe`,
      );
      downloadBase64(file.fileName, file.contentBase64, 'application/pdf');
    } catch (downloadError) {
      setFailure(downloadError instanceof ApiError ? downloadError.message : 'Não foi possível baixar o DANFE.');
    } finally {
      setPdfId(null);
    }
  }

  async function downloadMirror() {
    if (!salesOrderId) {
      setFailure('Escolha o pedido na busca.');
      return;
    }
    setMirroring(true);
    setFailure(null);
    try {
      const file = await apiFetch<{ fileName: string; contentBase64: string; gaps: string[] }>(
        `fiscal/documents/preview?salesOrderId=${salesOrderId}&kind=NFE`,
      );
      setMirrorGaps(file.gaps);
      downloadBase64(file.fileName, file.contentBase64, 'application/pdf');
      setNotice(
        file.gaps.length
          ? `Espelho baixado. Ainda falta: ${file.gaps.join(', ')}.`
          : 'Espelho baixado. Ele não tem valor fiscal. Se estiver certo, use Validar e emitir.',
      );
    } catch (mirrorError) {
      setFailure(mirrorError instanceof ApiError ? mirrorError.message : 'Não foi possível gerar o espelho.');
    } finally {
      setMirroring(false);
    }
  }

  async function issue(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!salesOrderId) {
      setFailure('Escolha o pedido na busca.');
      return;
    }
    setFailure(null);
    setNotice(null);
    try {
      if (kind === 'NFE') {
        const check = await apiFetch<{ gaps: string[]; ready: boolean }>(
          `fiscal/documents/preview?salesOrderId=${salesOrderId}&kind=NFE&check=1`,
        );
        setMirrorGaps(check.gaps);
        if (!check.ready) {
          setFailure(`A NF-e ainda não pode ser emitida. Falta: ${check.gaps.join(', ')}.`);
          return;
        }
      }
      const document = await apiFetch<FiscalDocument & { code?: string }>('fiscal/documents', {
        method: 'POST',
        body: JSON.stringify({
          salesOrderId,
          kind,
          idempotencyKey: crypto.randomUUID(),
        }),
      });
      if (document.status === 'REJECTED') {
        setFailure(document.rejectionReason ?? 'A SEFAZ recusou a nota.');
      } else {
        const sandbox = document.providerProtocol?.startsWith('SANDBOX') ?? false;
        setNotice(
          document.status === 'AUTHORIZED'
            ? sandbox
              ? `Documento de teste. Protocolo ${document.providerProtocol}. Não é nota da SEFAZ.`
              : `Nota autorizada pela SEFAZ. Protocolo ${document.providerProtocol}.`
            : 'Documento ficou na fila. Com certificado A1, a nota segue para a SEFAZ. Sem certificado, a homologação de teste devolve um protocolo SANDBOX.',
        );
      }
      documentsState.reload();
      ordersState.reload();
    } catch (issueError) {
      setFailure(issueError instanceof ApiError ? issueError.message : 'Não foi possível emitir.');
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Fiscal"
        description="NFC-e no varejo e NF-e no atacado. Nota rejeitada não marca o pedido como faturado."
      />
      {documentsState.error ? (
        <ErrorState message={documentsState.error} onRetry={documentsState.reload} />
      ) : null}
      {ordersState.error ? <ErrorState message={ordersState.error} onRetry={ordersState.reload} /> : null}
      {failure ? <InlineAlert tone="danger">{failure}</InlineAlert> : null}
      {notice ? <InlineAlert tone="success">{notice}</InlineAlert> : null}
      <InlineAlert tone="neutral">
        Com o certificado A1 da empresa, esta tela assina a NF-e ou a NFC-e e envia à SEFAZ. Sem o
        certificado, a homologação de teste completa o que faltar só neste documento e devolve um
        protocolo SANDBOX. Esse protocolo não é nota fiscal.
      </InlineAlert>
      <>
          {issuePermission.ready && !issuePermission.allowed ? (
            <p className="text-sm text-muted">Sua função não emite documento fiscal.</p>
          ) : (
          <form
            className="grid gap-3 rounded-xl border border-border bg-surface p-4 lg:grid-cols-[minmax(0,1.4fr)_16rem_auto] lg:items-end"
            onSubmit={(event) => void issue(event)}
          >
            <OrderSearch
              orders={invoiceable(orders)}
              value={salesOrderId}
              onChange={(orderId) => {
                setSalesOrderId(orderId);
                setMirrorGaps(null);
              }}
            />
            <Field
              id="fiscal-kind"
              label="Documento"
              info="NFC-e é o cupom da venda no balcão, para o consumidor. NF-e é a nota da venda para outra empresa, com os dados do cliente. Na NF-e, baixe o espelho antes de validar e emitir."
            >
              <Select
                id="fiscal-kind"
                name="kind"
                value={kind}
                onChange={(event) => {
                  setKind(event.target.value === 'NFE' ? 'NFE' : 'NFCE');
                  setMirrorGaps(null);
                }}
              >
                <option value="NFCE">NFC-e (cupom)</option>
                <option value="NFE">NF-e (nota)</option>
              </Select>
            </Field>
            <div className="flex flex-wrap gap-2">
              {kind === 'NFE' ? (
                <Button type="button" variant="secondary" disabled={!salesOrderId || mirroring} onClick={() => void downloadMirror()}>
                  {mirroring ? 'Gerando espelho...' : 'Baixar espelho'}
                </Button>
              ) : null}
              <Button type="submit" disabled={!salesOrderId}>
                {kind === 'NFE' ? 'Validar e emitir' : 'Emitir'}
              </Button>
            </div>
          </form>
          )}
          {ordersState.data && invoiceable(orders).length === 0 && issuePermission.allowed ? (
            <p className="text-sm text-muted">Nenhum pedido pronto para nota. Confirme a venda antes de emitir.</p>
          ) : null}
          {documentsState.loading && !documentsState.data ? (
            <LoadingState label="Carregando documentos..." compact />
          ) : null}
          <ul className="space-y-3">
            {documentsState.data && documents.length === 0 ? (
              <li className="rounded-xl border border-border bg-surface px-4 py-6 text-sm text-muted">
                Nenhum documento emitido.
              </li>
            ) : null}
            {documents.map((document) => {
              const order = orders.find((item) => item.id === document.salesOrderId);
              return (
              <li
                key={document.id}
                className="rounded-xl border border-border bg-surface p-4 text-sm"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold">
                      {documentLabel(document)} {document.number ?? 'sem número'}
                      <span className="ml-2 font-normal text-muted">{humanizeStatus(document.status)}</span>
                    </p>
                    <p className="mt-1 text-xs text-muted">
                      {document.purpose === 'PURCHASE_RETURN'
                        ? 'Devolução de compra'
                        : `Pedido ${order?.number ?? 'não localizado'}`}
                      {order?.customerName ? ` · ${order.customerName}` : ''}
                      {document.providerProtocol ? ` · Protocolo ${document.providerProtocol}` : ''}
                    </p>
                    {document.referencedAccessKey ? (
                      <p className="mt-1 break-all text-xs text-muted">
                        Referência {document.referencedAccessKey}
                      </p>
                    ) : null}
                    {document.accessKey ? (
                      <p className="mt-1 break-all text-xs text-muted">Chave {document.accessKey}</p>
                    ) : null}
                    {document.rejectionReason ? (
                      <p className="mt-1 text-xs text-danger">{document.rejectionReason}</p>
                    ) : null}
                  </div>
                  <span className="flex gap-2">
                    {document.kind === 'NFE' || document.kind === 'NFCE' ? (
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={pdfId === document.id}
                        onClick={() => void downloadDanfe(document.id)}
                      >
                        {pdfId === document.id ? 'Gerando PDF...' : 'Baixar PDF'}
                      </Button>
                    ) : null}
                    {document.salesOrderId && document.purpose !== 'SALE_RETURN' && document.purpose !== 'PURCHASE_RETURN' ? (
                      <Button variant="secondary" asChild>
                        <Link
                          href={`/imprimir/venda/${document.salesOrderId}?kind=${document.kind === 'NFE' ? 'INVOICE' : 'RECEIPT'}`}
                        >
                          Imprimir
                        </Link>
                      </Button>
                    ) : null}
                    {document.status === 'AUTHORIZED' && cancelPermission.allowed ? (
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() =>
                          void apiFetch(`fiscal/documents/${document.id}/cancel`, {
                            method: 'POST',
                          }).then(() => {
                            documentsState.reload();
                            ordersState.reload();
                          })
                        }
                      >
                        Cancelar
                      </Button>
                    ) : null}
                  </span>
                </div>
                <dl className="mt-3 grid gap-2 sm:grid-cols-4">
                  <Tax label="Base" value={document.taxBaseTotal} />
                  <Tax label="ICMS" value={document.icmsTotal} />
                  <Tax label="PIS" value={document.pisTotal} />
                  <Tax label="COFINS" value={document.cofinsTotal} />
                </dl>
              </li>
              );
            })}
          </ul>
      </>
    </div>
  );
}

function documentLabel(document: FiscalDocument): string {
  if (document.purpose === 'SALE_RETURN') return 'Devolução de venda';
  if (document.purpose === 'PURCHASE_RETURN') return 'Devolução de compra';
  return humanizeStatus(document.kind);
}

function invoiceable(orders: OrderView[]): OrderView[] {
  return orders
    .filter((order) => INVOICEABLE.has(order.status))
    .sort((left, right) => (right.createdAt ?? '').localeCompare(left.createdAt ?? ''));
}

function OrderSearch({
  orders,
  value,
  onChange,
}: {
  orders: OrderView[];
  value: string;
  onChange: (orderId: string) => void;
}): React.ReactNode {
  const rootRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const needle = query.trim().toLocaleLowerCase('pt-BR');
  const matches = needle
    ? orders.filter((order) => {
        const number = order.number.toLocaleLowerCase('pt-BR');
        const customer = (order.customerName ?? '').toLocaleLowerCase('pt-BR');
        return number.includes(needle) || customer.includes(needle);
      })
    : orders;
  const selected = orders.find((order) => order.id === value) ?? null;

  useEffect(() => {
    if (!open) return;
    function close(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  function choose(orderId: string) {
    onChange(orderId);
    setQuery('');
    setOpen(false);
  }

  return (
    <Field
      id="fiscal-order"
      label="Pedido"
      info="Clique para ver os cinco mais recentes e role para os anteriores. Digite o número do pedido para ir direto nele. Só entram vendas confirmadas, em separação ou enviadas."
    >
      <div ref={rootRef} className="relative">
        <Input
          id="fiscal-order"
          className="pr-10"
          value={open ? query : (selected ? orderLabel(selected) : '')}
          placeholder="Selecione ou digite o número"
          autoComplete="off"
          role="combobox"
          aria-expanded={open}
          aria-controls="fiscal-order-list"
          onClick={() => setOpen(true)}
          onFocus={() => {
            setOpen(true);
            setQuery('');
          }}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              setOpen(false);
              setQuery('');
            }
            if (event.key === 'Enter' && open && matches[0]) {
              event.preventDefault();
              choose(matches[0].id);
            }
          }}
        />
        <button
          type="button"
          className="absolute right-1 top-1 flex size-9 items-center justify-center text-muted"
          aria-label={open ? 'Fechar pedidos' : 'Abrir pedidos'}
          onMouseDown={(event) => {
            event.preventDefault();
            setOpen((current) => !current);
            setQuery('');
          }}
        >
          <span
            aria-hidden
            className={`size-2 border-b border-r border-current ${open ? '-translate-y-px rotate-[225deg]' : 'translate-y-px rotate-45'}`}
          />
        </button>
        {open ? (
          <ul
            id="fiscal-order-list"
            role="listbox"
            className="mt-1 max-h-[13.75rem] w-full overflow-y-auto rounded-xl border border-border bg-surface p-1"
          >
            {matches.length === 0 ? (
              <li className="px-3 py-2 text-sm text-muted">Nenhum pedido com esse número.</li>
            ) : (
              matches.map((order) => (
                <li key={order.id}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={order.id === value}
                    className={`min-h-11 w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-surface-subtle ${
                      order.id === value ? 'bg-surface-subtle font-medium' : ''
                    }`}
                    onMouseDown={(event) => {
                      event.preventDefault();
                      choose(order.id);
                    }}
                  >
                    {orderLabel(order)}
                  </button>
                </li>
              ))
            )}
          </ul>
        ) : null}
      </div>
    </Field>
  );
}

function orderLabel(order: OrderView): string {
  const total = order.total == null ? '' : ` · ${formatCurrency(order.total)}`;
  return `${order.number} · ${humanizeStatus(order.status)}${order.customerName ? ` · ${order.customerName}` : ''}${total}`;
}

function Tax({ label, value }: { label: string; value: string | null }): React.ReactNode {
  return (
    <div className="rounded-lg bg-surface-subtle px-3 py-2">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="font-medium tabular-nums">
        {value == null ? 'Não calculado' : formatCurrency(Number(value))}
      </dd>
    </div>
  );
}
