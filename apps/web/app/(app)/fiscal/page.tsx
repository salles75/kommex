'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { ErrorState, InlineAlert, LoadingState } from '@/components/ui/feedback';
import { Field, Input, Select } from '@/components/ui/fields';
import { PageHeader } from '@/components/ui/page';
import { usePermission } from '@/lib/access';
import { ApiError, apiFetch, normalizeOrders } from '@/lib/api';
import { formatCurrency, humanizeStatus } from '@/lib/format';
import { loadFiscalDocuments, type FiscalDocument } from '@/lib/screen-data';
import type { OrderView } from '@/lib/types';
import { useResource } from '@/lib/use-resource';

const INVOICEABLE = new Set(['CONFIRMED', 'PICKING', 'SHIPPED']);

export default function FiscalPage(): React.ReactNode {
  const loader = useCallback(async () => {
    const [documents, orders] = await Promise.all([
      loadFiscalDocuments(),
      apiFetch('sales/orders').then((payload) => normalizeOrders(payload)),
    ]);
    return { documents, orders };
  }, []);
  const issuePermission = usePermission('fiscal.issue');
  const cancelPermission = usePermission('fiscal.cancel');
  const { data, error, loading, reload } = useResource(loader, {
    key: 'screen:fiscal:desk',
    tags: ['fiscal', 'sales'],
  });
  const [failure, setFailure] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [salesOrderId, setSalesOrderId] = useState('');

  async function issue(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (!salesOrderId) {
      setFailure('Escolha o pedido na busca.');
      return;
    }
    setFailure(null);
    setNotice(null);
    try {
      const document = await apiFetch<FiscalDocument & { code?: string }>('fiscal/documents', {
        method: 'POST',
        body: JSON.stringify({
          salesOrderId,
          kind: String(form.get('kind') ?? 'NFCE'),
          idempotencyKey: crypto.randomUUID(),
        }),
      });
      setNotice(
        document.status === 'AUTHORIZED'
          ? `Documento autorizado em homologação. Protocolo ${document.providerProtocol}.`
          : 'Documento ficou na fila. Configure FISCAL_PROVIDER=sandbox só em homologação, ou conecte um provedor.',
      );
      await reload();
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
      {loading ? <LoadingState label="Carregando documentos..." /> : null}
      {error ? <ErrorState message={error} onRetry={reload} /> : null}
      {failure ? <InlineAlert tone="danger">{failure}</InlineAlert> : null}
      {notice ? <InlineAlert tone="success">{notice}</InlineAlert> : null}
      <InlineAlert>
        Para a nota seguir, cadastre o CNPJ, a cidade e a UF em Empresa, e o NCM e o CFOP no
        produto. ICMS, PIS e COFINS usam as alíquotas desse produto. Essa memória não é o XML da
        SEFAZ. O documento oficial depende do provedor fiscal e da conferência do contador.
      </InlineAlert>
      {data ? (
        <>
          {issuePermission.allowed ? (
          <form
            className="surface-enter grid gap-3 rounded-xl border border-border bg-surface p-4 lg:grid-cols-[minmax(0,1.4fr)_16rem_auto] lg:items-start"
            onSubmit={(event) => void issue(event)}
          >
            <OrderSearch
              orders={invoiceable(data.orders)}
              value={salesOrderId}
              onChange={setSalesOrderId}
            />
            <Field
              id="fiscal-kind"
              label="Documento"
              info="NFC-e é o cupom da venda no balcão, para o consumidor. NF-e é a nota da venda para outra empresa, com os dados do cliente."
            >
              <Select id="fiscal-kind" name="kind" defaultValue="NFCE">
                <option value="NFCE">NFC-e (cupom)</option>
                <option value="NFE">NF-e (nota)</option>
              </Select>
            </Field>
            <Button type="submit" disabled={!salesOrderId}>
              Emitir
            </Button>
          </form>
          ) : (
            <p className="text-sm text-muted">Sua função não emite documento fiscal.</p>
          )}
          {invoiceable(data.orders).length === 0 && issuePermission.allowed ? (
            <p className="text-sm text-muted">Nenhum pedido pronto para nota. Confirme a venda antes de emitir.</p>
          ) : null}
          <ul className="surface-enter space-y-3">
            {data.documents.length === 0 ? (
              <li className="rounded-xl border border-border bg-surface px-4 py-6 text-sm text-muted">
                Nenhum documento emitido.
              </li>
            ) : null}
            {data.documents.map((document) => {
              const order = data.orders.find((item) => item.id === document.salesOrderId);
              return (
              <li
                key={document.id}
                className="rounded-xl border border-border bg-surface p-4 text-sm"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold">
                      {humanizeStatus(document.kind)} {document.number ?? 'sem número'}
                      <span className="ml-2 font-normal text-muted">{humanizeStatus(document.status)}</span>
                    </p>
                    <p className="mt-1 text-xs text-muted">
                      Pedido {order?.number ?? 'não localizado'}
                      {order?.customerName ? ` · ${order.customerName}` : ''}
                      {document.providerProtocol ? ` · Protocolo ${document.providerProtocol}` : ''}
                    </p>
                    {document.rejectionReason ? (
                      <p className="mt-1 text-xs text-danger">{document.rejectionReason}</p>
                    ) : null}
                  </div>
                  <span className="flex gap-2">
                    <Button variant="secondary" asChild>
                      <Link
                        href={`/imprimir/venda/${document.salesOrderId}?kind=${document.kind === 'NFE' ? 'INVOICE' : 'RECEIPT'}`}
                      >
                        Imprimir
                      </Link>
                    </Button>
                    {document.status === 'AUTHORIZED' && cancelPermission.allowed ? (
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() =>
                          void apiFetch(`fiscal/documents/${document.id}/cancel`, {
                            method: 'POST',
                          }).then(() => reload())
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
      ) : null}
    </div>
  );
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
