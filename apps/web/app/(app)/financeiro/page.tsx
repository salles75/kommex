'use client';

import { useCallback, useMemo, useState } from 'react';
import Link from 'next/link';

import { Button } from '@/components/ui/button';
import { ErrorState, InlineAlert, LoadingState } from '@/components/ui/feedback';
import { Field, Input } from '@/components/ui/fields';
import { Modal } from '@/components/ui/modal';
import { Card, PageHeader } from '@/components/ui/page';
import {
  ApiError,
  apiFetch,
} from '@/lib/api';
import { formatCurrency } from '@/lib/format';
import { parseLocalizedDecimal } from '@/lib/form-utils';
import { financeResource, loadFinance } from '@/lib/screen-data';
import { useResource } from '@/lib/use-resource';

interface Title {
  id: string;
  amount: string;
  balance: string;
  dueDate: string;
  status: string;
  installment?: number;
  customerId?: string;
  supplierId?: string;
  salesOrderId?: string;
  purchaseOrderId?: string;
}

type Focus = 'all' | 'pay-today' | 'receive-today' | 'pay-late';

export default function FinancePage(): React.ReactNode {
  const loader = useCallback(() => loadFinance(), []);
  const { data, error, loading, reload } = useResource(loader, financeResource);
  const [failure, setFailure] = useState<string | null>(null);
  const [settlement, setSettlement] = useState<{
    kind: 'receivables' | 'payables';
    title: Title;
  } | null>(null);
  const [settlementAmount, setSettlementAmount] = useState('');
  const [settling, setSettling] = useState(false);
  const [focus, setFocus] = useState<Focus>('all');
  const today = localIsoDate();

  const payables = useMemo(() => data?.payables ?? [], [data?.payables]);
  const receivables = useMemo(() => data?.receivables ?? [], [data?.receivables]);
  const payToday = useMemo(() => openOn(payables, today), [payables, today]);
  const receiveToday = useMemo(() => openOn(receivables, today), [receivables, today]);
  const payLate = useMemo(() => openBefore(payables, today), [payables, today]);
  const receiveLate = useMemo(() => openBefore(receivables, today), [receivables, today]);
  const days = useMemo(() => nextDays(today, 10), [today]);
  const chart = useMemo(
    () =>
      days.map((day) => ({
        day,
        pay: sumMoney(openOn(payables, day).map((title) => title.balance)),
        receive: sumMoney(openOn(receivables, day).map((title) => title.balance)),
      })),
    [days, payables, receivables],
  );
  const chartMax = Math.max(1, ...chart.map((point) => Math.max(point.pay, point.receive)));
  const latePayables = [...payLate]
    .sort((left, right) => moneyUnits(right.balance) - moneyUnits(left.balance))
    .slice(0, 5);

  async function settle() {
    if (!settlement) return;
    const amount = parseLocalizedDecimal(settlementAmount);
    if (amount == null || amount <= 0 || amount > Number(settlement.title.balance)) {
      setFailure('Informe um valor válido, maior que zero e até o saldo em aberto.');
      return;
    }
    setFailure(null);
    setSettling(true);
    try {
      await apiFetch(`finance/${settlement.kind}/${settlement.title.id}/settle`, {
        method: 'POST',
        body: JSON.stringify({ amount }),
      });
      setSettlement(null);
      await reload();
    } catch (settleError) {
      setFailure(
        settleError instanceof ApiError ? settleError.message : 'Não foi possível baixar o título.',
      );
    } finally {
      setSettling(false);
    }
  }

  function openSettlement(kind: 'receivables' | 'payables', title: Title) {
    setSettlement({ kind, title });
    setSettlementAmount(String(Number(title.balance)));
    setFailure(null);
  }

  const visiblePayables =
    focus === 'pay-today' ? payToday : focus === 'pay-late' ? payLate : payables;
  const visibleReceivables = focus === 'receive-today' ? receiveToday : receivables;

  return (
    <div className="space-y-6">
      <PageHeader title="Finanças" description="O que vence hoje e o que já passou da data." />
      {loading ? <LoadingState label="Carregando títulos..." /> : null}
      {error ? <ErrorState message={error} onRetry={reload} /> : null}
      {failure ? <InlineAlert tone="danger">{failure}</InlineAlert> : null}

      {data ? (
        <>
          <div className="grid gap-4 xl:grid-cols-[17rem_minmax(0,1fr)_20rem]">
            <div className="space-y-3">
              <Card className="bg-[#ff9f1c] p-5 text-white">
                <p className="text-4xl font-semibold leading-none">{new Date().getDate()}</p>
                <p className="mt-2 text-sm capitalize">{weekdayLabel(new Date())}</p>
                <p className="text-sm text-white/80">{monthYear(new Date())}</p>
              </Card>
              <SummaryButton
                active={focus === 'pay-today'}
                className="bg-[#e24b4b]"
                kicker="Pagar hoje"
                count={payToday.length}
                amount={formatCurrency(sumMoney(payToday.map((title) => title.balance)))}
                onClick={() => setFocus(focus === 'pay-today' ? 'all' : 'pay-today')}
              />
              <SummaryButton
                active={focus === 'receive-today'}
                className="bg-[#3d8bfd]"
                kicker="Receber hoje"
                count={receiveToday.length}
                amount={formatCurrency(sumMoney(receiveToday.map((title) => title.balance)))}
                onClick={() => setFocus(focus === 'receive-today' ? 'all' : 'receive-today')}
              />
            </div>

            <Card className="p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="font-semibold">Próximos 10 dias</h2>
                  <p className="mt-1 text-sm text-muted">
                    Valores em aberto por data de vencimento.
                  </p>
                </div>
                <div className="flex gap-3 text-xs text-muted">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2 rounded-full bg-[#e24b4b]" /> Pagar
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2 rounded-full bg-[#3d8bfd]" /> Receber
                  </span>
                </div>
              </div>
              <div className="mt-6 grid grid-cols-10 items-end gap-2">
                {chart.map((point) => (
                  <div key={point.day} className="flex flex-col items-center gap-2">
                    <div className="flex h-28 items-end gap-1">
                      <span
                        className="w-2 rounded-full bg-[#e24b4b]"
                        style={{
                          height:
                            point.pay > 0
                              ? `${Math.max(8, (point.pay / chartMax) * 112)}px`
                              : '0px',
                        }}
                        title={`Pagar ${formatCurrency(point.pay)}`}
                      />
                      <span
                        className="w-2 rounded-full bg-[#3d8bfd]"
                        style={{
                          height:
                            point.receive > 0
                              ? `${Math.max(8, (point.receive / chartMax) * 112)}px`
                              : '0px',
                        }}
                        title={`Receber ${formatCurrency(point.receive)}`}
                      />
                    </div>
                    <span className="text-[10px] text-muted">{point.day.slice(8)}</span>
                  </div>
                ))}
              </div>
            </Card>

            <Card className="p-5">
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-semibold">Maiores atrasos a pagar</h2>
                <button
                  type="button"
                  className="text-xs font-semibold text-primary"
                  onClick={() => setFocus(focus === 'pay-late' ? 'all' : 'pay-late')}
                >
                  {focus === 'pay-late' ? 'Ver todos' : 'Filtrar'}
                </button>
              </div>
              {latePayables.length ? (
                <ul className="mt-4 divide-y">
                  {latePayables.map((title) => (
                    <li
                      key={title.id}
                      className="flex items-center justify-between gap-3 py-3 text-sm"
                    >
                      <span>
                        <span className="block font-medium">
                          {data?.suppliers.get(title.supplierId ?? '') ?? 'Fornecedor'}
                        </span>
                        <span className="text-xs text-muted">
                          Venceu {formatDue(title.dueDate)}
                        </span>
                      </span>
                      <span className="font-semibold text-[#e24b4b]">
                        {formatCurrency(Number(title.balance))}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-4 text-sm text-muted">Nenhum pagamento em atraso.</p>
              )}
              {receiveLate.length ? (
                <p className="mt-4 text-xs text-muted">
                  {receiveLate.length}{' '}
                  {receiveLate.length === 1 ? 'recebimento atrasado' : 'recebimentos atrasados'},{' '}
                  {formatCurrency(sumMoney(receiveLate.map((title) => title.balance)))}.
                </p>
              ) : null}
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <TitleList
              title="A receber"
              rows={visibleReceivables}
              nameOf={(title) => data.customers.get(title.customerId ?? '') ?? 'Cliente'}
              canSettle={data.canSettle}
              onSettle={(title) => openSettlement('receivables', title)}
            />
            <TitleList
              title="A pagar"
              rows={visiblePayables}
              nameOf={(title) => data.suppliers.get(title.supplierId ?? '') ?? 'Fornecedor'}
              canSettle={data.canSettle}
              onSettle={(title) => openSettlement('payables', title)}
            />
          </div>
        </>
      ) : null}
      <Modal
        open={settlement !== null}
        title={settlement?.kind === 'receivables' ? 'Baixar recebimento' : 'Baixar pagamento'}
        description="Informe quanto foi recebido ou pago. Se restar saldo, o título fica parcial."
        onClose={() => setSettlement(null)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setSettlement(null)} disabled={settling}>
              Cancelar
            </Button>
            <Button
              onClick={() => void settle()}
              disabled={
                settling ||
                !settlementAmount.trim() ||
                !((parseLocalizedDecimal(settlementAmount) ?? 0) > 0) ||
                (parseLocalizedDecimal(settlementAmount) ?? 0) >
                  Number(settlement?.title.balance ?? 0)
              }
            >
              {settling ? 'Baixando...' : 'Confirmar baixa'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {failure ? <InlineAlert tone="danger">{failure}</InlineAlert> : null}
          {settlement ? (
            <>
              <p className="rounded-xl bg-surface-subtle p-4 text-sm">
                Saldo em aberto: <strong>{formatCurrency(Number(settlement.title.balance))}</strong>
              </p>
              <Field id="settlement-amount" label="Valor da baixa" required>
                <Input
                  id="settlement-amount"
                  autoFocus
                  inputMode="decimal"
                  value={settlementAmount}
                  onChange={(event) => setSettlementAmount(event.target.value)}
                />
              </Field>
            </>
          ) : null}
        </div>
      </Modal>
    </div>
  );
}

function SummaryButton({
  active,
  className,
  kicker,
  count,
  amount,
  onClick,
}: {
  active: boolean;
  className: string;
  kicker: string;
  count: number;
  amount: string;
  onClick: () => void;
}): React.ReactNode {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`w-full rounded-2xl p-5 text-left text-white shadow-card ${className} ${active ? 'ring-2 ring-white ring-offset-2 ring-offset-background' : ''}`}
    >
      <span className="text-xs font-semibold uppercase tracking-[0.14em] text-white/80">
        {kicker}
      </span>
      <span className="mt-2 block text-2xl font-semibold">{amount}</span>
      <span className="mt-1 block text-sm text-white/80">
        {count} {count === 1 ? 'título' : 'títulos'}
      </span>
    </button>
  );
}

function TitleList({
  title,
  rows,
  nameOf,
  canSettle,
  onSettle,
}: {
  title: string;
  rows: Title[];
  nameOf: (title: Title) => string;
  canSettle: boolean;
  onSettle: (title: Title) => void;
}): React.ReactNode {
  return (
    <Card>
      <h2 className="border-b px-5 py-4 text-sm font-semibold">
        {title}
        <span className="ml-2 font-medium text-muted">{rows.length}</span>
      </h2>
      {rows.length ? (
        <ul className="divide-y">
          {rows.map((row) => (
            <li key={row.id} className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
              <span>
                <span className="block font-medium">{nameOf(row)}</span>
                <span className="text-muted">
                  {formatCurrency(Number(row.balance))} de {formatCurrency(Number(row.amount))} ·
                  vence {formatDue(row.dueDate)} · {titleStatus(row.status)}
                </span>
                {row.salesOrderId || row.purchaseOrderId ? (
                  <Link
                    href={
                      row.salesOrderId
                        ? `/vendas/${row.salesOrderId}`
                        : `/compras/${row.purchaseOrderId}`
                    }
                    className="mt-1 block text-xs font-semibold text-primary hover:underline"
                  >
                    Abrir documento de origem
                  </Link>
                ) : null}
              </span>
              {canSettle && (row.status === 'OPEN' || row.status === 'PARTIAL') ? (
                <Button type="button" variant="secondary" onClick={() => onSettle(row)}>
                  Baixar
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-5 py-6 text-sm text-muted">Nenhum título neste filtro.</p>
      )}
    </Card>
  );
}

function openOn(rows: Title[], day: string): Title[] {
  return rows.filter((row) => isOpen(row.status) && row.dueDate === day);
}

function openBefore(rows: Title[], day: string): Title[] {
  return rows.filter((row) => isOpen(row.status) && row.dueDate < day);
}

function isOpen(status: string): boolean {
  return status === 'OPEN' || status === 'PARTIAL';
}

function localIsoDate(date = new Date()): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function nextDays(start: string, count: number): string[] {
  const [year, month, day] = start.split('-').map(Number);
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(year, (month ?? 1) - 1, (day ?? 1) + index);
    return localIsoDate(date);
  });
}

function moneyUnits(value: string): number {
  const negative = value.trim().startsWith('-');
  const [whole, fraction = ''] = value.trim().replace('-', '').split('.');
  const units =
    Number.parseInt(whole || '0', 10) * 10000 +
    Number.parseInt((fraction + '0000').slice(0, 4), 10);
  return negative ? -units : units;
}

function sumMoney(values: string[]): number {
  const total = values.reduce((sum, value) => sum + moneyUnits(value), 0);
  return total / 10000;
}

function formatDue(value: string): string {
  const [year, month, day] = value.split('-');
  return year && month && day ? `${day}/${month}/${year}` : value;
}

function weekdayLabel(date: Date): string {
  return date.toLocaleDateString('pt-BR', { weekday: 'long' });
}

function monthYear(date: Date): string {
  return date.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
}

function titleStatus(status: string): string {
  if (status === 'OPEN') return 'em aberto';
  if (status === 'PARTIAL') return 'parcial';
  if (status === 'PAID') return 'pago';
  if (status === 'CANCELED') return 'cancelado';
  return status;
}
