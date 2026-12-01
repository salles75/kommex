'use client';

import { useCallback, useEffect, useState } from 'react';

import { saleFiscalScenario } from '@/components/fiscal/issue-sale-note';
import { useRetailHotkeys } from '@/lib/retail-hotkeys';
import { spoolReceipt, type DadosNfce } from '@/lib/silent-print';
import { Button } from '@/components/ui/button';
import { ErrorState, InlineAlert, LoadingState } from '@/components/ui/feedback';
import { Field, Input, Select } from '@/components/ui/fields';
import { Modal } from '@/components/ui/modal';
import { Card, PageHeader } from '@/components/ui/page';
import { usePermission } from '@/lib/access';
import { ApiError, apiFetch } from '@/lib/api';
import { createIdempotencyKey } from '@/lib/idempotency';
import { formatCurrency, formatDate, humanizeStatus } from '@/lib/format';
import { parseLocalizedDecimal } from '@/lib/form-utils';
import { cashResource, loadCash, loadSales, salesLoadedFromCache, salesResource } from '@/lib/screen-data';
import { useResource } from '@/lib/use-resource';
import { describeFailure } from '@/lib/failure';
import { pendingOnOtherComputers, syncLabel, useSyncStatus } from '@/lib/sync-status';

type Dialog = 'terminal' | 'supply' | 'withdrawal' | 'close' | null;

export default function CashPage(): React.ReactNode {
  const loader = useCallback(() => loadCash(), []);
  const sessionPermission = usePermission('cash.session');
  const movementPermission = usePermission('cash.movement');
  const { data, error, loading, reload } = useResource(loader, cashResource);
  const salesLoader = useCallback(() => loadSales(), []);
  const sales = useResource(salesLoader, salesResource);
  const [lookup, setLookup] = useState('');
  useEffect(() => {
    const venda = new URLSearchParams(window.location.search).get('venda');
    if (venda) setLookup(venda);
  }, []);
  const [paidNote, setPaidNote] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [registerId, setRegisterId] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [offlineSales, setOfflineSales] = useState(false);
  const [summary, setSummary] = useState<{
    operatorName: string | null;
    openingAmount: string;
    cashSales: string;
    pixSales: string;
    cardSales: string;
    salesTotal: string;
  } | null>(null);
  useEffect(() => {
    if (sales.data) setOfflineSales(salesLoadedFromCache());
  }, [sales.data]);

  const cloud = useSyncStatus(() => {
    void sales.reload();
    void reload();
  });
  const cloudLabel = syncLabel(cloud);
  const open = data?.sessions.find((session) => session.status === 'OPEN') ?? null;
  useEffect(() => {
    if (!open) {
      setSummary(null);
      return;
    }
    let active = true;
    void apiFetch<{
      operatorName: string | null;
      openingAmount: string;
      cashSales: string;
      pixSales: string;
      cardSales: string;
      salesTotal: string;
    }>(`cash/sessions/${open.id}/summary`)
      .then((row) => {
        if (active) setSummary(row);
      })
      .catch(() => {
        if (active) setSummary(null);
      });
    return () => {
      active = false;
    };
  }, [open?.id, data]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.repeat || event.ctrlKey || event.altKey || event.metaKey) return;
      if (event.key === 'F3' && sessionPermission.allowed) {
        event.preventDefault();
        setDialog('terminal');
        return;
      }
      if (!open) return;
      if (event.key === 'F4' && movementPermission.allowed) {
        event.preventDefault();
        setDialog('supply');
      }
      if (event.key === 'F6' && movementPermission.allowed) {
        event.preventDefault();
        setDialog('withdrawal');
      }
      if (event.key === 'F9' && sessionPermission.allowed) {
        event.preventDefault();
        setDialog('close');
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [movementPermission.allowed, open, sessionPermission.allowed]);

  const sessionWarehouseId =
    data?.registers.find((register) => register.id === open?.registerId)?.warehouseId ?? '';
  const awaiting = (sales.data ?? []).filter((order) => order.status === 'DRAFT');
  const needle = lookup.trim().toLocaleLowerCase('pt-BR');
  const matched = awaiting.filter((order) => !needle || order.number.toLocaleLowerCase('pt-BR').includes(needle));
  const pendingFiscal = (sales.data ?? []).filter(
    (order) =>
      order.status === 'CONFIRMED' &&
      (order.channel ?? 'ORDER') === 'COUNTER' &&
      (order.fiscalStatus ?? 'NONE') !== 'AUTHORIZED',
  );
  const selectedRegister = data?.registers.find((register) => register.id === (registerId || data.registers[0]?.id));
  const selectedWarehouse = warehouseId || data?.warehouses[0]?.id || '';

  async function run(action: () => Promise<unknown>, message: string) {
    setBusy(true);
    setFailure(null);
    try {
      await action();
      setDialog(null);
      await reload();
    } catch (caught) {
      setFailure(describeFailure(caught, message));
    } finally {
      setBusy(false);
    }
  }

  function amountOf(form: FormData, name: string): number {
    const parsed = parseLocalizedDecimal(String(form.get(name) ?? ''));
    return parsed != null && parsed > 0 ? parsed : 0;
  }

  async function deliverCoupon(orderId: string, documentId: string, dadosNfce?: DadosNfce): Promise<string | null> {
    const printed = await spoolReceipt(orderId, dadosNfce);
    if (!printed.printed) window.open(`/imprimir/fiscal/${documentId}`, '_blank', 'noopener');
    return printed.where;
  }

  useRetailHotkeys({
    onSearch: () => document.getElementById('cash-sale-lookup')?.focus(),
    onPay: () => document.getElementById('cash-sale-lookup')?.focus(),
    onClose: () => document.querySelector<HTMLFormElement>('form[data-cash-pay]')?.requestSubmit(),
    onCancel: () => setLookup(''),
  });

  return (
    <div className="space-y-4">
      <PageHeader
        title="Caixa"
        description="A pré-venda chega reservada. O recebimento confirma a venda, baixa o estoque, lança o caixa e dispara a NFC-e. Se a SEFAZ recusar, a venda continua paga e a nota fica pendente."
        actions={
          sessionPermission.allowed ? (
            <Button className="whitespace-nowrap" variant="secondary" onClick={() => setDialog('terminal')}>
              Terminais
              <span className="text-xs font-medium opacity-70">F3</span>
            </Button>
          ) : null
        }
      />
      {cloudLabel ? <InlineAlert tone={cloud?.phase === 'offline' || cloud?.maintenance ? 'danger' : 'neutral'}>{cloudLabel}</InlineAlert> : null}
      {loading ? <LoadingState label="Carregando caixa..." /> : null}
      {error ? <ErrorState message={error} onRetry={reload} /> : null}
      {failure ? <InlineAlert tone="danger">{failure}</InlineAlert> : null}
      {data && !open ? (
        <Card className="mx-auto max-w-lg p-6">
          <h2 className="text-xl font-semibold">Caixa fechado</h2>
          <p className="mt-1 text-sm text-muted">
            Informe o fundo de troco e o terminal. Esse valor é o dinheiro que já está na gaveta, não é venda.
          </p>
          {data.registers.length === 0 ? (
            <div className="mt-5 space-y-3">
              <p className="text-sm text-muted">Crie um terminal antes de abrir o turno.</p>
              {sessionPermission.allowed ? (
                <Button onClick={() => setDialog('terminal')}>Criar terminal</Button>
              ) : null}
            </div>
          ) : sessionPermission.allowed ? (
            <form
              id="cash-open"
              className="mt-5 grid gap-4"
              onSubmit={(event) => {
                event.preventDefault();
                if (!selectedRegister) return;
                const form = new FormData(event.currentTarget);
                void run(
                  () =>
                    apiFetch('cash/sessions', {
                      method: 'POST',
                      body: JSON.stringify({
                        registerId: selectedRegister.id,
                        openingAmount: amountOf(form, 'openingAmount'),
                        idempotencyKey: createIdempotencyKey(),
                      }),
                    }),
                  'Não foi possível abrir o turno.',
                );
              }}
            >
              <Field id="cash-register" label="Terminal">
                <Select
                  id="cash-register"
                  value={selectedRegister?.id ?? ''}
                  onChange={(event) => setRegisterId(event.target.value)}
                >
                  {data.registers.map((register) => (
                    <option key={register.id} value={register.id}>
                      {register.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field id="opening-amount" label="Fundo de troco / saldo inicial">
                <Input id="opening-amount" name="openingAmount" inputMode="decimal" required placeholder="0,00" />
              </Field>
              <Button type="submit" className="min-h-12 w-full text-base" disabled={busy || !selectedRegister}>
                {busy ? 'Abrindo...' : 'Abrir turno de caixa'}
              </Button>
            </form>
          ) : (
            <p className="mt-4 text-sm text-muted">Sua função não abre nem fecha o caixa.</p>
          )}
          {awaiting.length > 0 ? (
            <p className="mt-4 text-sm text-muted">
              {awaiting.length} {awaiting.length === 1 ? 'nota aguarda' : 'notas aguardam'} pagamento. Abra o turno para receber.
            </p>
          ) : null}
        </Card>
      ) : null}

      {data && open ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-surface px-4 py-3">
            <div>
              <p className="text-sm font-semibold text-success">Caixa aberto</p>
              <p className="text-lg font-semibold">
                {registerName(data.registers, open.registerId)}
                {summary?.operatorName ? ` · ${summary.operatorName}` : ''}
              </p>
            </div>
            {sessionPermission.allowed ? (
              <div className="flex flex-wrap gap-2">
                {movementPermission.allowed ? (
                  <>
                    <Button variant="secondary" onClick={() => setDialog('supply')}>
                      Suprimento <span className="text-xs opacity-70">F4</span>
                    </Button>
                    <Button variant="secondary" onClick={() => setDialog('withdrawal')}>
                      Sangria <span className="text-xs opacity-70">F6</span>
                    </Button>
                  </>
                ) : null}
                <Button onClick={() => setDialog('close')}>
                  Fechar turno <span className="text-xs opacity-70">F9</span>
                </Button>
              </div>
            ) : (
              <p className="text-sm text-muted">Sua função não abre nem fecha o caixa.</p>
            )}
          </div>
          <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
            <Summary label="Saldo inicial" value={money(summary?.openingAmount ?? open.openingAmount)} detail="Fundo de troco da abertura." />
            <Summary label="Vendas em dinheiro" value={money(summary?.cashSales ?? null, '—')} detail="Dinheiro das vendas, já sem o troco." />
            <Summary label="Vendas em Pix" value={money(summary?.pixSales ?? null, '—')} detail="Informado no recebimento. Sem confirmação de banco." />
            <Summary label="Vendas em cartão" value={money(summary?.cardSales ?? null, '—')} detail="Informado no recebimento." />
            <Summary label="Total do turno" value={money(summary?.salesTotal ?? null, '—')} detail="Dinheiro líquido, Pix, cartão e crédito da loja." />
          </section>
        </>
      ) : null}

      {data && open ? (
          <Card className="p-4">
            <h2 className="text-sm font-semibold">Vendas aguardando pagamento</h2>
            <p className="mt-1 text-sm text-muted">
              Bipe a pré-venda ou digite o número. Pedido, balcão e campo só confirmam aqui, com o pagamento gravado no turno.
            </p>
            <div className="mt-3 max-w-lg">
              <Field id="cash-sale-lookup" label="Pré-venda">
                <Input
                  id="cash-sale-lookup"
                  value={lookup}
                  placeholder="Bipe a pré-venda ou digite o número..."
                  onChange={(event) => setLookup(event.target.value)}
                />
              </Field>
            </div>
            {sales.loading ? <p className="mt-3 text-sm text-muted">Carregando vendas...</p> : null}
            {sales.error ? <ErrorState message={sales.error} onRetry={sales.reload} /> : null}
            {offlineSales ? (
              <p className="mt-3 text-sm text-muted">
                A lista é a cópia salva neste caixa. Receber e emitir a NFC-e continuam na API.
              </p>
            ) : null}
            {paidNote ? <div className="mt-3"><InlineAlert tone="success">{paidNote}</InlineAlert></div> : null}
            <ul className="mt-3 divide-y">
              {matched.map((order) => (
                <li key={order.id} className="grid gap-3 py-3 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
                  <div>
                    <p className="font-medium">Venda {order.number}</p>
                    {pendingOnOtherComputers(order.replicaSyncedAt, Boolean(cloud?.configured)) ? (
                      <p className="text-sm text-muted">Ainda não chegou aos outros caixas.</p>
                    ) : null}
                    <p className="text-sm text-muted">
                      {order.customerName ?? 'Consumidor'} ·{' '}
                      {data.warehouses.find((warehouse) => warehouse.id === order.warehouseId)?.name ?? 'Depósito'} ·{' '}
                      {formatCurrency(order.total)} · {order.items.length}{' '}
                      {order.items.length === 1 ? 'item' : 'itens'}
                    </p>
                    {sessionWarehouseId && order.warehouseId !== sessionWarehouseId ? (
                      <p className="text-sm text-danger">O turno aberto está em outro depósito.</p>
                    ) : (
                      <p className="text-xs text-muted">Se os valores ficarem vazios, o total entra em dinheiro.</p>
                    )}
                  </div>
                  <form
                    data-cash-pay
                    className="grid gap-2 sm:grid-cols-4"
                    onSubmit={(event) => {
                      event.preventDefault();
                      if (!open) {
                        setFailure('Abra o turno antes de receber.');
                        return;
                      }
                      const form = new FormData(event.currentTarget);
                      const typed = [
                        { method: 'CASH' as const, amount: amountOf(form, 'cash') },
                        { method: 'PIX' as const, amount: amountOf(form, 'pix') },
                        { method: 'CARD' as const, amount: amountOf(form, 'card') },
                      ].filter((tender) => tender.amount > 0);
                      const tenders = typed.length
                        ? typed
                        : [{ method: 'CASH' as const, amount: order.total }];
                      const scenario = saleFiscalScenario({
                        channel: order.channel,
                        carrierName: order.carrierName,
                        customerTaxPayerType: order.customerTaxPayerType,
                        customerState: order.customerState,
                        issuerState: data?.warehouses.find((warehouse) => warehouse.id === order.warehouseId)?.state,
                      });
                      void run(async () => {
                        await apiFetch(`sales/orders/${order.id}/confirm`, {
                          method: 'POST',
                          body: JSON.stringify({ sessionId: open.id, tenders }),
                        });
                        if (scenario.kind !== 'NFCE') {
                          setPaidNote(`Venda ${order.number} recebida. ${scenario.reason} Abra o pedido para emitir a NF-e.`);
                          window.open(`/vendas/${order.id}`, '_blank', 'noopener');
                          await sales.reload();
                          return;
                        }
                        try {
                          const document = await apiFetch<{
                            id: string;
                            status?: string;
                            series?: string | null;
                            number?: number | null;
                            accessKey?: string | null;
                            providerProtocol?: string | null;
                            payload?: { contingency?: boolean } | null;
                          }>('fiscal/documents', {
                            method: 'POST',
                            body: JSON.stringify({
                              salesOrderId: order.id,
                              kind: 'NFCE',
                              idempotencyKey: createIdempotencyKey(),
                            }),
                          });
                          const where = await deliverCoupon(order.id, document.id, {
                            accessKey: document.accessKey,
                            series: document.series,
                            number: document.number,
                            protocol: document.providerProtocol,
                            contingency: document.payload?.contingency === true,
                            authorized: document.status === 'AUTHORIZED',
                          });
                          const contingency = document.payload?.contingency === true && document.status !== 'AUTHORIZED';
                          setPaidNote(
                            contingency
                              ? `Venda ${order.number} recebida. A SEFAZ não respondeu: a NFC-e assinada saiu em contingência${where ? ` para ${where}` : ''}. Transmita em até 24 horas.`
                              : where
                                ? `Venda ${order.number} recebida. A NFC-e foi para ${where}.`
                                : `Venda ${order.number} recebida. A NFC-e abriu na tela porque não há impressora de cupom vinculada.`,
                          );
                        } catch (caught) {
                          const reason = describeFailure(caught, 'não foi possível emitir a NFC-e');
                          setPaidNote(
                            `Venda ${order.number} está paga, com estoque e financeiro baixados. A NFC-e ficou pendente: ${reason}`,
                          );
                        }
                        await sales.reload();
                      }, 'Não foi possível receber esta venda.');
                    }}
                  >
                    <Input name="cash" inputMode="decimal" placeholder="Dinheiro" aria-label={`Dinheiro da venda ${order.number}`} />
                    <Input name="pix" inputMode="decimal" placeholder="Pix" aria-label={`Pix da venda ${order.number}`} />
                    <Input name="card" inputMode="decimal" placeholder="Cartão" aria-label={`Cartão da venda ${order.number}`} />
                    <Button
                      type="submit"
                      disabled={busy || !open || (sessionWarehouseId !== '' && order.warehouseId !== sessionWarehouseId)}
                    >
                      Receber
                    </Button>
                  </form>
                </li>
              ))}
            </ul>
            {!sales.loading && matched.length === 0 ? (
              <p className="mt-3 text-sm text-muted">Nenhuma nota de balcão aguardando pagamento.</p>
            ) : null}
            {pendingFiscal.length > 0 ? (
              <div className="mt-4 border-t pt-4">
                <h3 className="text-sm font-semibold">Pagas, NFC-e pendente</h3>
                <p className="mt-1 text-sm text-muted">
                  O estoque e o caixa já foram baixados. Se a SEFAZ não responder, a NFC-e assinada fica em contingência por até 24 horas. Dado recusado continua para correção e retransmissão.
                </p>
                <ul className="mt-3 divide-y">
                  {pendingFiscal.map((order) => {
                    const scenario = saleFiscalScenario({
                      channel: order.channel,
                      carrierName: order.carrierName,
                      customerTaxPayerType: order.customerTaxPayerType,
                      customerState: order.customerState,
                      issuerState: data?.warehouses.find((warehouse) => warehouse.id === order.warehouseId)?.state,
                    });
                    return (
                      <li key={order.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                        <div>
                          <p className="font-medium">Venda {order.number}</p>
                          {pendingOnOtherComputers(order.replicaSyncedAt, Boolean(cloud?.configured)) ? (
                            <p className="text-sm text-muted">Ainda não chegou aos outros caixas.</p>
                          ) : null}
                          <p className="text-sm text-muted">
                            {formatCurrency(order.total)} · {scenario.kind === 'NFE' ? 'Pede NF-e' : 'NFC-e pendente'}
                          </p>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {scenario.kind === 'NFCE' ? (
                            <>
                              <Button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void run(async () => {
                                    const document = await apiFetch<{
                                      id: string;
                                      status?: string;
                                      series?: string | null;
                                      number?: number | null;
                                      accessKey?: string | null;
                                      providerProtocol?: string | null;
                                      payload?: { contingency?: boolean } | null;
                                    }>('fiscal/documents', {
                                      method: 'POST',
                                      body: JSON.stringify({
                                        salesOrderId: order.id,
                                        kind: 'NFCE',
                                        idempotencyKey: createIdempotencyKey(),
                                      }),
                                    });
                                    const where = await deliverCoupon(order.id, document.id, {
                                      accessKey: document.accessKey,
                                      series: document.series,
                                      number: document.number,
                                      protocol: document.providerProtocol,
                                      contingency: document.payload?.contingency === true,
                                      authorized: document.status === 'AUTHORIZED',
                                    });
                                    setPaidNote(
                                      document.status === 'QUEUED'
                                        ? `NFC-e da venda ${order.number} ficou na fila.`
                                        : where
                                          ? `NFC-e da venda ${order.number} enviada para ${where}.`
                                          : `NFC-e da venda ${order.number} aberta na tela.`,
                                    );
                                    await sales.reload();
                                  }, 'Não foi possível retransmitir a NFC-e.')
                                }
                              >
                                Retransmitir
                              </Button>
                              <Button
                                type="button"
                                variant="secondary"
                                disabled={busy}
                                onClick={() =>
                                  void run(async () => {
                                    const document = await apiFetch<{
                                      id: string;
                                      status?: string;
                                      series?: string | null;
                                      number?: number | null;
                                      accessKey?: string | null;
                                      providerProtocol?: string | null;
                                      payload?: { contingency?: boolean } | null;
                                    }>('fiscal/documents', {
                                      method: 'POST',
                                      body: JSON.stringify({
                                        salesOrderId: order.id,
                                        kind: 'NFCE',
                                        contingency: true,
                                        idempotencyKey: createIdempotencyKey(),
                                      }),
                                    });
                                    const where = await deliverCoupon(order.id, document.id, {
                                      accessKey: document.accessKey,
                                      series: document.series,
                                      number: document.number,
                                      protocol: document.providerProtocol,
                                      contingency: true,
                                      authorized: document.status === 'AUTHORIZED',
                                    });
                                    setPaidNote(
                                      where
                                        ? `NFC-e da venda ${order.number} em contingência, enviada para ${where}.`
                                        : `NFC-e da venda ${order.number} emitida em contingência. O cupom abriu na tela.`,
                                    );
                                    await sales.reload();
                                  }, 'Não foi possível emitir em contingência.')
                                }
                              >
                                Contingência
                              </Button>
                            </>
                          ) : (
                            <Button type="button" variant="secondary" asChild>
                              <a href={`/vendas/${order.id}`}>Abrir para NF-e</a>
                            </Button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : null}
          </Card>
      ) : null}

          {data ? (
          <Card className="p-4">
            <h2 className="text-sm font-semibold">Histórico de turnos</h2>
            {data.sessions.length === 0 ? (
              <p className="mt-3 text-sm text-muted">Nenhum turno ainda.</p>
            ) : (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full min-w-[40rem] text-left text-sm">
                  <thead className="text-xs text-muted">
                    <tr>
                      <th className="py-2 font-medium">Quando</th>
                      <th className="py-2 font-medium">Terminal</th>
                      <th className="py-2 font-medium">Situação</th>
                      <th className="py-2 text-right font-medium">Fundo</th>
                      <th className="py-2 text-right font-medium">Esperado</th>
                      <th className="py-2 text-right font-medium">Contado</th>
                      <th className="py-2 text-right font-medium">Diferença</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.sessions.map((session) => (
                      <tr key={session.id} className="border-t">
                        <td className="py-2">{formatDate(session.openedAt)}</td>
                        <td className="py-2">{registerName(data.registers, session.registerId)}</td>
                        <td className="py-2">{humanizeStatus(session.status)}</td>
                        <td className="py-2 text-right tabular-nums">{money(session.openingAmount)}</td>
                        <td className="py-2 text-right tabular-nums">{money(session.expectedCash, '—')}</td>
                        <td className="py-2 text-right tabular-nums">{money(session.countedCash, '—')}</td>
                        <td className="py-2 text-right tabular-nums">{difference(session.differenceCash)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
          ) : null}

      <Modal
        open={dialog === 'terminal'}
        title="Terminais"
        description="Cada terminal aponta para um depósito. A venda de balcão só entra no turno aberto desse depósito."
        onClose={() => setDialog(null)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setDialog(null)} disabled={busy}>
              Cancelar
            </Button>
            <Button type="submit" form="cash-terminal" disabled={busy}>
              {busy ? 'Salvando...' : 'Criar terminal'}
            </Button>
          </>
        }
      >
        {data && data.registers.length > 0 ? (
          <ul className="mb-4 divide-y rounded-xl border border-border">
            {data.registers.map((register) => (
              <li key={register.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                <span>
                  <span className="block font-medium">{register.name}</span>
                  <span className="text-xs text-muted">
                    {data.warehouses.find((warehouse) => warehouse.id === register.warehouseId)?.name ?? 'Depósito'}
                  </span>
                </span>
                {open?.registerId === register.id ? (
                  <span className="rounded-full bg-primary-soft px-2 py-1 text-xs font-semibold text-primary">Em uso</span>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mb-4 text-sm text-muted">Nenhum terminal cadastrado.</p>
        )}
        <form
          id="cash-terminal"
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            const warehouse = data?.warehouses.find((item) => item.id === String(form.get('warehouseId')));
            if (!warehouse) return;
            void run(
              () =>
                apiFetch('cash/registers', {
                  method: 'POST',
                  body: JSON.stringify({
                    branchId: warehouse.branchId,
                    warehouseId: warehouse.id,
                    name: String(form.get('name') ?? ''),
                  }),
                }),
              'Não foi possível criar o terminal.',
            );
          }}
        >
          <Field
            id="register-name"
            label="Nome"
            info="Como a equipe chama esse caixa. Serve para achar o turno certo quando existe mais de um ponto de venda."
          >
            <Input id="register-name" name="name" required placeholder="Caixa 1" />
          </Field>
          <Field
            id="register-warehouse"
            label="Depósito"
            info="As vendas deste terminal saem deste depósito. O turno aberto trava o PDV nesse mesmo depósito."
          >
            <Select
              id="register-warehouse"
              name="warehouseId"
              value={selectedWarehouse}
              onChange={(event) => setWarehouseId(event.target.value)}
            >
              {(data?.warehouses ?? []).map((warehouse) => (
                <option key={warehouse.id} value={warehouse.id}>
                  {warehouse.name}
                </option>
              ))}
            </Select>
          </Field>
        </form>
      </Modal>

      <Modal
        open={dialog === 'supply' || dialog === 'withdrawal'}
        title={dialog === 'withdrawal' ? 'Sangria' : 'Suprimento'}
        description={
          dialog === 'withdrawal'
            ? 'Tire dinheiro da gaveta. A sangria não pode passar do que o sistema entende que está no caixa.'
            : 'Coloque dinheiro na gaveta, por exemplo troco trazido do banco.'
        }
        onClose={() => setDialog(null)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setDialog(null)} disabled={busy}>
              Cancelar
            </Button>
            <Button type="submit" form="cash-move" disabled={busy || !open}>
              {busy ? 'Salvando...' : 'Registrar'}
            </Button>
          </>
        }
      >
        <form
          id="cash-move"
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (!open || (dialog !== 'supply' && dialog !== 'withdrawal')) return;
            const form = new FormData(event.currentTarget);
            const kind = dialog === 'withdrawal' ? 'WITHDRAWAL' : 'SUPPLY';
            void run(
              () =>
                apiFetch(`cash/sessions/${open.id}/movements`, {
                  method: 'POST',
                  body: JSON.stringify({
                    kind,
                    amount: amountOf(form, 'amount'),
                    reason: String(form.get('reason') ?? ''),
                  }),
                }),
              'Não foi possível registrar o movimento.',
            );
          }}
        >
          <Field
            id="movement-amount"
            label="Valor"
            info="Quanto entrou ou saiu da gaveta neste momento. Não é o total do dia."
          >
            <Input id="movement-amount" name="amount" inputMode="decimal" required placeholder="0,00" />
          </Field>
          <Field
            id="movement-reason"
            label="Motivo"
            info="Uma frase curta para achar esse movimento depois. Exemplo: troco do banco, ou pagamento de motoboy."
          >
            <Input id="movement-reason" name="reason" required />
          </Field>
        </form>
      </Modal>

      <Modal
        open={dialog === 'close'}
        title="Fechamento cego"
        description="Conte só o dinheiro da gaveta. Pix e cartão não entram nessa conta. A diferença entre o contado e o esperado aparece no histórico depois de gravar."
        onClose={() => setDialog(null)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setDialog(null)} disabled={busy}>
              Voltar
            </Button>
            <Button type="submit" form="cash-close" disabled={busy || !open}>
              {busy ? 'Fechando...' : 'Fechar turno'}
            </Button>
          </>
        }
      >
        <form
          id="cash-close"
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (!open) return;
            const form = new FormData(event.currentTarget);
            void run(
              () =>
                apiFetch(`cash/sessions/${open.id}/close`, {
                  method: 'POST',
                  body: JSON.stringify({ countedCash: amountOf(form, 'countedCash') }),
                }),
              'Não foi possível fechar o turno.',
            );
          }}
        >
          <Field
            id="counted-cash"
            label="Dinheiro contado"
            info="O que você contou na gaveta agora. O esperado é calculado no fechamento: fundo, mais suprimentos, mais dinheiro das vendas, menos sangrias e menos troco."
          >
            <Input id="counted-cash" name="countedCash" inputMode="decimal" required placeholder="0,00" />
          </Field>
        </form>
      </Modal>
    </div>
  );
}

function Summary({ label, value, detail }: { label: string; value: string; detail: string }): React.ReactNode {
  return (
    <Card className="p-4">
      <p className="text-xs font-medium text-muted">{label}</p>
      <p className="mt-1 text-lg font-semibold">{value}</p>
      <p className="mt-1 text-xs text-muted">{detail}</p>
    </Card>
  );
}

function registerName(registers: Array<{ id: string; name: string }>, id: string): string {
  return registers.find((register) => register.id === id)?.name ?? 'Terminal';
}

function money(value: string | null, empty = 'Não informado'): string {
  if (value == null || value === '') return empty;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? formatCurrency(parsed) : value;
}

function difference(value: string | null): string {
  if (value == null || value === '') return '—';
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed === 0) return money(value);
  return parsed > 0 ? `+${formatCurrency(parsed)}` : formatCurrency(parsed);
}
