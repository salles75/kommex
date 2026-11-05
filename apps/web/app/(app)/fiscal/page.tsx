'use client';

import { IconSend } from '@tabler/icons-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useRef, useState } from 'react';

import { saleFiscalScenario } from '@/components/fiscal/issue-sale-note';
import { Button } from '@/components/ui/button';
import { ErrorState, InlineAlert, LoadingState } from '@/components/ui/feedback';
import { Field, FieldHelp, Input, Select, Textarea } from '@/components/ui/fields';
import { Badge, PageHeader } from '@/components/ui/page';
import { usePermission } from '@/lib/access';
import { ApiError, apiFetch } from '@/lib/api';
import { createIdempotencyKey } from '@/lib/idempotency';
import { downloadBase64 } from '@/lib/download';
import { formatCurrency, humanizeStatus } from '@/lib/format';
import {
  fiscalResource,
  loadFiscalDocuments,
  loadOrganization,
  loadSales,
  organizationResource,
  salesResource,
  type FiscalDocument,
} from '@/lib/screen-data';
import type { OrderView } from '@/lib/types';
import { useResource } from '@/lib/use-resource';

const INVOICEABLE = new Set(['CONFIRMED', 'PICKING', 'SHIPPED']);

export default function FiscalPage(): React.ReactNode {
  return (
    <Suspense fallback={<LoadingState label="Carregando fiscal..." />}>
      <FiscalScreen />
    </Suspense>
  );
}

function FiscalScreen(): React.ReactNode {
  const documentsLoader = useCallback(() => loadFiscalDocuments(), []);
  const ordersLoader = useCallback(() => loadSales(), []);
  const issuePermission = usePermission('fiscal.issue');
  const cancelPermission = usePermission('fiscal.cancel');
  const organizationLoader = useCallback(() => loadOrganization(), []);
  const documentsState = useResource(documentsLoader, fiscalResource);
  const ordersState = useResource(ordersLoader, salesResource);
  const organizationState = useResource(organizationLoader, organizationResource);
  const documents = documentsState.data ?? [];
  const orders = ordersState.data ?? [];
  const [failure, setFailure] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [salesOrderId, setSalesOrderId] = useState('');
  const [kind, setKind] = useState<'NFCE' | 'NFE'>('NFCE');
  const [pdfId, setPdfId] = useState<string | null>(null);
  const [xmlId, setXmlId] = useState<string | null>(null);
  const [mirroring, setMirroring] = useState(false);
  const [mirrorGaps, setMirrorGaps] = useState<string[] | null>(null);
  const requestedOrder = useSearchParams().get('pedido');
  const appliedOrder = useRef<string | null>(null);

  useEffect(() => {
    function atalho(event: KeyboardEvent) {
      const buscar = event.key === 'F2' || ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k');
      if (!buscar) return;
      event.preventDefault();
      document.getElementById('fiscal-order')?.focus();
    }
    window.addEventListener('keydown', atalho);
    return () => window.removeEventListener('keydown', atalho);
  }, []);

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

  async function downloadXml(documentId: string) {
    setXmlId(documentId);
    setFailure(null);
    try {
      const file = await apiFetch<{ fileName: string; contentBase64: string }>(
        `fiscal/documents/${documentId}/xml`,
      );
      downloadBase64(file.fileName, file.contentBase64, 'application/xml');
    } catch (downloadError) {
      setFailure(downloadError instanceof ApiError ? downloadError.message : 'Não foi possível baixar o XML.');
    } finally {
      setXmlId(null);
    }
  }

  async function cancelDocument(documentId: string) {
    setFailure(null);
    try {
      await apiFetch(`fiscal/documents/${documentId}/cancel`, { method: 'POST' });
      documentsState.reload();
      ordersState.reload();
    } catch (cancelError) {
      setFailure(cancelError instanceof ApiError ? cancelError.message : 'Não foi possível cancelar a nota.');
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
          idempotencyKey: createIdempotencyKey(),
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
            : 'Documento ficou na fila. Com A1 ou A2 cuja chave esteja no arquivo, a nota segue para a SEFAZ. Sem essa chave, a homologação de teste devolve um protocolo SANDBOX.',
        );
      }
      documentsState.reload();
      ordersState.reload();
    } catch (issueError) {
      setFailure(issueError instanceof ApiError ? issueError.message : 'Não foi possível emitir.');
    }
  }

  const ambiente = ambienteLabel(organizationState.data?.branches);
  const linhas = documents.map((document) => ({
    document,
    order: orders.find((item) => item.id === document.salesOrderId) ?? null,
  }));

  return (
    <div className="space-y-4">
      <PageHeader
        title="Fiscal"
        actions={
          <div className="flex items-center gap-2">
            {ambiente ? <Badge tone={ambiente.tone}>{ambiente.label}</Badge> : null}
            <FieldHelp label="certificado e ambiente fiscal">
              Com certificado A1, ou A2 cuja chave esteja no arquivo, a emissão assina a NF-e ou a
              NFC-e e envia à SEFAZ. A2 só no cartão e A3 ficam na mídia: o servidor identifica o
              certificado e não assina. Sem chave no arquivo, a homologação de teste devolve um
              protocolo SANDBOX. Esse protocolo não é nota fiscal. Nota rejeitada não marca o pedido
              como faturado.
            </FieldHelp>
          </div>
        }
      />
      {documentsState.error ? (
        <ErrorState message={documentsState.error} onRetry={documentsState.reload} />
      ) : null}
      {ordersState.error ? <ErrorState message={ordersState.error} onRetry={ordersState.reload} /> : null}
      {failure ? <InlineAlert tone="danger">{failure}</InlineAlert> : null}
      {notice ? <InlineAlert tone="success">{notice}</InlineAlert> : null}
      {issuePermission.ready && !issuePermission.allowed ? (
        <p className="text-sm text-muted">Sua função não emite documento fiscal.</p>
      ) : (
        <form
          className="grid gap-3 rounded-2xl border border-border bg-surface p-4 xl:grid-cols-[minmax(16rem,1.6fr)_minmax(14rem,18rem)_auto] xl:items-end"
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
            label="Tipo de documento"
            info="NFC-e modelo 65 é varejo presencial ou entrega local para consumidor final. NF-e modelo 55 é pedido, venda online ou despacho. O tipo errado é recusado."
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
              <option value="NFCE">NFC-e modelo 65</option>
              <option value="NFE">NF-e modelo 55</option>
            </Select>
          </Field>
          <div className="flex flex-wrap gap-2">
            {kind === 'NFE' ? (
              <Button type="button" variant="secondary" disabled={!salesOrderId || mirroring} onClick={() => void downloadMirror()}>
                {mirroring ? 'Gerando espelho...' : 'Baixar espelho'}
              </Button>
            ) : null}
            <Button type="submit" className="min-h-12 px-6" disabled={!salesOrderId}>
              <IconSend className="size-4" />
              {kind === 'NFE' ? 'Validar e emitir' : 'Emitir'}
            </Button>
          </div>
        </form>
      )}
      {(() => {
        const selected = orders.find((item) => item.id === salesOrderId);
        if (!selected || !issuePermission.allowed) return null;
        const scenario = saleFiscalScenario(selected);
        return (
          <p className="text-sm text-muted">
            Esta venda pede {scenario.kind === 'NFE' ? 'NF-e modelo 55' : 'NFC-e modelo 65'}. {scenario.reason}
            {mirrorGaps?.length ? ` Falta: ${mirrorGaps.join(', ')}.` : ''}
          </p>
        );
      })()}
      {ordersState.data && invoiceable(orders).length === 0 && issuePermission.allowed ? (
        <p className="text-sm text-muted">Nenhum pedido pronto para nota. Confirme a venda antes de emitir.</p>
      ) : null}
      {documentsState.loading && !documentsState.data ? (
        <LoadingState label="Carregando documentos..." compact />
      ) : null}
      {documentsState.data && documents.length === 0 ? (
        <p className="rounded-2xl border border-border bg-surface px-4 py-6 text-sm text-muted">
          Nenhum documento emitido.
        </p>
      ) : null}
      {linhas.length > 0 ? (
        <>
          <div className="hidden overflow-x-auto rounded-2xl border border-border bg-surface md:block">
            <table className="w-full min-w-[960px] text-left text-sm">
              <thead className="bg-surface-subtle text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th className="px-4 py-3 font-semibold">Nota</th>
                  <th className="px-4 py-3 font-semibold">Pedido</th>
                  <th className="px-4 py-3 font-semibold">Protocolo</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-3 py-3 text-right font-semibold">Base</th>
                  <th className="px-3 py-3 text-right font-semibold">ICMS</th>
                  <th className="px-3 py-3 text-right font-semibold">PIS</th>
                  <th className="px-3 py-3 text-right font-semibold">COFINS</th>
                  <th className="px-4 py-3 text-right font-semibold">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {linhas.map(({ document, order }) => (
                  <tr key={document.id} className="align-top">
                    <td className="px-4 py-3">
                      <p className="font-medium">{documentLabel(document)} {document.number ?? 'sem número'}</p>
                      <p className="text-xs text-muted">{modelLabel(document.kind)}</p>
                    </td>
                    <td className="px-4 py-3">
                      <p>{order?.number ?? (document.salesOrderId ? 'Não localizado' : '—')}</p>
                      {order?.customerName ? <p className="text-xs text-muted">{order.customerName}</p> : null}
                    </td>
                    <td className="max-w-[12rem] px-4 py-3 break-all text-xs">{document.providerProtocol ?? '—'}</td>
                    <td className="px-4 py-3">
                      <Badge tone={statusTone(document.status)}>{humanizeStatus(document.status)}</Badge>
                      {document.rejectionReason ? <p className="mt-1 text-xs text-danger">{document.rejectionReason}</p> : null}
                    </td>
                    <TaxCell value={document.taxBaseTotal} />
                    <TaxCell value={document.icmsTotal} />
                    <TaxCell value={document.pisTotal} />
                    <TaxCell value={document.cofinsTotal} />
                    <td className="px-4 py-3">
                      <div className="flex flex-col items-end gap-2">
                        <NoteActions
                          document={document}
                          pdfId={pdfId}
                          xmlId={xmlId}
                          canCancel={cancelPermission.allowed}
                          onPdf={(noteId) => void downloadDanfe(noteId)}
                          onXml={(noteId) => void downloadXml(noteId)}
                          onCancel={(noteId) => void cancelDocument(noteId)}
                        />
                        {document.status === 'AUTHORIZED' && document.kind === 'NFE' && issuePermission.allowed ? (
                          <CorrectionForm documentId={document.id} />
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="space-y-3 md:hidden">
            {linhas.map(({ document, order }) => (
              <li key={document.id} className="space-y-3 rounded-2xl border border-border bg-surface p-4 text-sm">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold">{documentLabel(document)} {document.number ?? 'sem número'}</p>
                    <p className="text-xs text-muted">{modelLabel(document.kind)}</p>
                  </div>
                  <Badge tone={statusTone(document.status)}>{humanizeStatus(document.status)}</Badge>
                </div>
                <p className="text-xs text-muted">
                  Pedido {order?.number ?? 'não localizado'}
                  {document.providerProtocol ? ` · ${document.providerProtocol}` : ''}
                </p>
                {document.rejectionReason ? <p className="text-xs text-danger">{document.rejectionReason}</p> : null}
                <dl className="grid grid-cols-2 gap-2">
                  <Tax label="Base" value={document.taxBaseTotal} />
                  <Tax label="ICMS" value={document.icmsTotal} />
                  <Tax label="PIS" value={document.pisTotal} />
                  <Tax label="COFINS" value={document.cofinsTotal} />
                </dl>
                <NoteActions
                  document={document}
                  pdfId={pdfId}
                  xmlId={xmlId}
                  canCancel={cancelPermission.allowed}
                  onPdf={(noteId) => void downloadDanfe(noteId)}
                  onXml={(noteId) => void downloadXml(noteId)}
                  onCancel={(noteId) => void cancelDocument(noteId)}
                />
                {document.status === 'AUTHORIZED' && document.kind === 'NFE' && issuePermission.allowed ? (
                  <CorrectionForm documentId={document.id} />
                ) : null}
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}

function CorrectionForm({ documentId }: { documentId: string }): React.ReactNode {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await apiFetch<{ sequence: number; protocol: string | null }>(
        `fiscal/documents/${documentId}/corrections`,
        {
          method: 'POST',
          body: JSON.stringify({ text, idempotencyKey: createIdempotencyKey() }),
        },
      );
      setDone(`Carta de correção ${result.sequence} registrada. Protocolo ${result.protocol ?? 'sem protocolo'}.`);
      setText('');
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Não foi possível registrar a carta de correção.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="mt-3 space-y-2" onSubmit={(event) => void submit(event)}>
      <Field
        id={`cce-${documentId}`}
        label="Carta de correção"
        info="Corrige texto da NF-e autorizada. Não muda valor, imposto, destinatário nem data. Mínimo de 15 caracteres. A NFC-e não aceita esta carta."
      >
        <Textarea
          id={`cce-${documentId}`}
          minLength={15}
          maxLength={1000}
          value={text}
          onChange={(event) => setText(event.target.value)}
          required
        />
      </Field>
      {error ? <InlineAlert tone="danger">{error}</InlineAlert> : null}
      {done ? <InlineAlert tone="success">{done}</InlineAlert> : null}
      <Button type="submit" variant="secondary" disabled={busy || text.trim().length < 15}>
        {busy ? 'Registrando...' : 'Registrar carta de correção'}
      </Button>
    </form>
  );
}

function NoteActions({
  document,
  pdfId,
  xmlId,
  canCancel,
  onPdf,
  onXml,
  onCancel,
}: {
  document: FiscalDocument;
  pdfId: string | null;
  xmlId: string | null;
  canCancel: boolean;
  onPdf: (id: string) => void;
  onXml: (id: string) => void;
  onCancel: (id: string) => void;
}): React.ReactNode {
  const nfe = document.kind === 'NFE';
  const autorizado = document.status === 'AUTHORIZED';
  return (
    <span className="flex flex-wrap justify-end gap-1.5">
      <Button
        type="button"
        variant="secondary"
        className="h-9 whitespace-nowrap px-3"
        disabled={pdfId === document.id}
        onClick={() => onPdf(document.id)}
      >
        {pdfId === document.id ? 'Gerando PDF...' : 'Baixar PDF'}
      </Button>
      {nfe && document.hasXml ? (
        <Button
          type="button"
          variant="secondary"
          className="h-9 whitespace-nowrap px-3"
          disabled={xmlId === document.id}
          onClick={() => onXml(document.id)}
        >
          {xmlId === document.id ? 'Gerando XML...' : 'Baixar XML'}
        </Button>
      ) : null}
      {autorizado ? (
        <Button variant="secondary" className="h-9 whitespace-nowrap px-3" asChild>
          <Link href={`/imprimir/fiscal/${document.id}`}>Imprimir</Link>
        </Button>
      ) : null}
      {autorizado && canCancel ? (
        <Button
          type="button"
          variant="secondary"
          className="h-9 whitespace-nowrap px-3"
          title={nfe ? 'Cancelamento em até 24 horas' : 'Cancelamento em até 30 minutos'}
          onClick={() => onCancel(document.id)}
        >
          Cancelar
        </Button>
      ) : null}
    </span>
  );
}

function documentLabel(document: FiscalDocument): string {
  if (document.purpose === 'SALE_RETURN') return 'Devolução de venda';
  if (document.purpose === 'PURCHASE_RETURN') return 'Devolução de compra';
  return document.kind === 'NFCE' ? 'NFC-e' : 'NF-e';
}

function modelLabel(kind: string): string {
  return kind === 'NFCE' ? 'Modelo 65' : 'Modelo 55';
}

function statusTone(status: string): 'success' | 'danger' | 'neutral' | 'warning' {
  if (status === 'AUTHORIZED') return 'success';
  if (status === 'REJECTED') return 'danger';
  if (status === 'CANCELED' || status === 'CANCELLED') return 'neutral';
  return 'warning';
}

function ambienteLabel(
  branches: Array<{ fiscalEnvironment: string }> | undefined,
): { label: string; tone: 'success' | 'warning' } | null {
  if (!branches?.length) return null;
  const producao = branches.every((branch) => branch.fiscalEnvironment === 'PRODUCTION');
  return producao
    ? { label: 'Ambiente: Produção', tone: 'success' }
    : { label: 'Ambiente: Homologação', tone: 'warning' };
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
      info="F2 ou Ctrl+K abre esta busca. Digite o número do pedido. Só entram vendas confirmadas, em separação ou enviadas."
    >
      <div ref={rootRef} className="relative">
        <Input
          id="fiscal-order"
          className="pr-16"
          value={open ? query : (selected ? orderLabel(selected) : '')}
          placeholder="F2 ou digite o número"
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
        <kbd className="pointer-events-none absolute top-1/2 right-11 hidden -translate-y-1/2 rounded-md border border-border px-1.5 py-0.5 text-[10px] font-semibold text-muted sm:inline">
          F2
        </kbd>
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

function TaxCell({ value }: { value: string | null }): React.ReactNode {
  return (
    <td className="px-3 py-3 text-right text-xs tabular-nums text-muted">
      {value == null ? '—' : formatCurrency(Number(value))}
    </td>
  );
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
