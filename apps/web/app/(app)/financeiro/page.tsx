'use client';

import { useCallback, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  IconAlertCircle,
  IconArrowDownLeft,
  IconArrowUpRight,
  IconCalendar,
  IconCash,
  IconChevronLeft,
  IconChevronRight,
  IconWallet,
} from '@tabler/icons-react';

import { Button } from '@/components/ui/button';
import { ErrorState, InlineAlert, LoadingState } from '@/components/ui/feedback';
import { Field, Input } from '@/components/ui/fields';
import { Modal } from '@/components/ui/modal';
import { Badge, Card, PageHeader } from '@/components/ui/page';
import { ApiError, apiFetch } from '@/lib/api';
import { formatCurrency } from '@/lib/format';
import { parseLocalizedDecimal } from '@/lib/form-utils';
import { financeResource, loadFinance } from '@/lib/screen-data';
import { cn } from '@/lib/styles';
import { useResource } from '@/lib/use-resource';
import { describeFailure } from '@/lib/failure';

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

type Focus = 'all' | 'pay-today' | 'receive-today' | 'pay-late' | 'receive-late';

const PAGE_SIZE = 8;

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
  const latePayables = useMemo(
    () =>
      [...payLate]
        .sort((left, right) => moneyUnits(right.balance) - moneyUnits(left.balance))
        .slice(0, 5),
    [payLate],
  );
  const lateReceivables = useMemo(
    () =>
      [...receiveLate]
        .sort((left, right) => moneyUnits(right.balance) - moneyUnits(left.balance))
        .slice(0, 5),
    [receiveLate],
  );
  const payTodayAmount = sumMoney(payToday.map((title) => title.balance));
  const receiveTodayAmount = sumMoney(receiveToday.map((title) => title.balance));
  const dayBalance = diffMoney(
    receiveToday.map((title) => title.balance),
    payToday.map((title) => title.balance),
  );
  const todayDate = dateFromIso(today);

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
        describeFailure(settleError, 'Não foi possível baixar o título.',)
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

  function toggleFocus(next: Focus) {
    setFocus((current) => (current === next ? 'all' : next));
  }

  const visiblePayables =
    focus === 'pay-today' ? payToday : focus === 'pay-late' ? payLate : payables;
  const visibleReceivables =
    focus === 'receive-today'
      ? receiveToday
      : focus === 'receive-late'
        ? receiveLate
        : receivables;

  return (
    <div className="space-y-6">
      <PageHeader title="Finanças" description="O que vence hoje e o que já passou da data." />
      {loading ? <LoadingState label="Carregando títulos..." /> : null}
      {error ? <ErrorState message={error} onRetry={reload} /> : null}
      {failure ? <InlineAlert tone="danger">{failure}</InlineAlert> : null}

      {data ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Card className="p-4">
              <div className="flex items-start justify-between gap-3">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">Hoje</p>
                <span className="grid size-8 place-items-center rounded-lg bg-primary-soft text-primary">
                  <IconCalendar className="size-4" aria-hidden="true" />
                </span>
              </div>
              <p className="mt-3 text-3xl font-semibold leading-none">{todayDate.getDate()}</p>
              <p className="mt-2 text-sm font-medium capitalize">{weekdayLabel(todayDate)}</p>
              <p className="text-xs capitalize text-muted">{monthYear(todayDate)}</p>
            </Card>
            <SummaryButton
              active={focus === 'pay-today'}
              tone="danger"
              icon={IconArrowUpRight}
              kicker="Pagar hoje"
              count={payToday.length}
              amount={formatCurrency(payTodayAmount)}
              onClick={() => toggleFocus('pay-today')}
            />
            <SummaryButton
              active={focus === 'receive-today'}
              tone="success"
              icon={IconArrowDownLeft}
              kicker="Receber hoje"
              count={receiveToday.length}
              amount={formatCurrency(receiveTodayAmount)}
              onClick={() => toggleFocus('receive-today')}
            />
            <Card className="p-4">
              <div className="flex items-start justify-between gap-3">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">
                  Balanço previsto
                </p>
                <span className="grid size-8 place-items-center rounded-lg bg-surface-subtle text-muted">
                  <IconWallet className="size-4" aria-hidden="true" />
                </span>
              </div>
              <p
                className={cn(
                  'mt-3 text-2xl font-semibold leading-none',
                  dayBalance < 0 ? 'text-danger' : dayBalance > 0 ? 'text-success' : 'text-foreground',
                )}
              >
                {formatCurrency(dayBalance)}
              </p>
              <p className="mt-2 text-xs text-muted">Entradas menos saídas que vencem hoje.</p>
            </Card>
          </div>

          <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
            <Card className="p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="font-semibold">Próximos 10 dias</h2>
                  <p className="mt-1 text-sm text-muted">
                    Valores em aberto por data de vencimento.
                  </p>
                </div>
                <div className="flex gap-3 text-xs text-muted">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2 rounded-full bg-danger" /> Pagar
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2 rounded-full bg-success" /> Receber
                  </span>
                </div>
              </div>
              <div className="mt-6 overflow-x-auto">
                <div className="grid min-w-[36rem] grid-cols-10 items-end gap-2">
                  {chart.map((point) => {
                    const label = dayLabel(point.day);
                    const isToday = point.day === today;
                    return (
                      <div key={point.day} className="flex flex-col items-center gap-2">
                        <div className="flex h-40 w-full items-end justify-center gap-1">
                          <span
                            className="w-3 rounded-t-md bg-danger transition-[height] duration-300 sm:w-4"
                            style={{
                              height:
                                point.pay > 0
                                  ? `${Math.max(8, (point.pay / chartMax) * 160)}px`
                                  : '0px',
                            }}
                            title={`Pagar ${formatCurrency(point.pay)}`}
                          />
                          <span
                            className="w-3 rounded-t-md bg-success transition-[height] duration-300 sm:w-4"
                            style={{
                              height:
                                point.receive > 0
                                  ? `${Math.max(8, (point.receive / chartMax) * 160)}px`
                                  : '0px',
                            }}
                            title={`Receber ${formatCurrency(point.receive)}`}
                          />
                        </div>
                        <span
                          className={cn(
                            'text-center text-[10px] leading-tight text-muted',
                            isToday && 'font-semibold text-foreground',
                          )}
                        >
                          {label.day}
                          <span className="block capitalize">{label.weekday}</span>
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </Card>

            <Card className="h-fit p-5">
              <h2 className="font-semibold">Maiores atrasos</h2>
              <LateList
                title="A pagar"
                rows={latePayables}
                empty="Nenhum pagamento em atraso."
                active={focus === 'pay-late'}
                nameOf={(title) => data.suppliers.get(title.supplierId ?? '') ?? 'Fornecedor'}
                onFilter={() => toggleFocus('pay-late')}
              />
              <LateList
                title="A receber"
                rows={lateReceivables}
                empty="Nenhum recebimento em atraso."
                active={focus === 'receive-late'}
                nameOf={(title) => data.customers.get(title.customerId ?? '') ?? 'Cliente'}
                onFilter={() => toggleFocus('receive-late')}
              />
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <TitleList
              key={`receber-${focus}`}
              title="Títulos a receber"
              icon={IconArrowDownLeft}
              rows={visibleReceivables}
              nameOf={(title) => data.customers.get(title.customerId ?? '') ?? 'Cliente'}
              canSettle={data.canSettle}
              onSettle={(title) => openSettlement('receivables', title)}
            />
            <TitleList
              key={`pagar-${focus}`}
              title="Títulos a pagar"
              icon={IconArrowUpRight}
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
  tone,
  icon: Icon,
  kicker,
  count,
  amount,
  onClick,
}: {
  active: boolean;
  tone: 'danger' | 'success';
  icon: typeof IconCash;
  kicker: string;
  count: number;
  amount: string;
  onClick: () => void;
}): React.ReactNode {
  const accent = tone === 'danger' ? 'text-danger' : 'text-success';
  const soft = tone === 'danger' ? 'bg-danger-soft text-danger' : 'bg-success-soft text-success';
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'rounded-2xl border border-border bg-surface p-4 text-left shadow-card transition-colors hover:border-primary/30',
        active && 'ring-2 ring-primary',
      )}
    >
      <span className="flex items-start justify-between gap-3">
        <span className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">{kicker}</span>
        <span className={cn('grid size-8 place-items-center rounded-lg', soft)}>
          <Icon className="size-4" aria-hidden="true" />
        </span>
      </span>
      <span className={cn('mt-3 block text-2xl font-semibold leading-none', accent)}>{amount}</span>
      <span className="mt-2 block text-xs text-muted">
        {count} {count === 1 ? 'título' : 'títulos'}
      </span>
    </button>
  );
}

function LateList({
  title,
  rows,
  empty,
  active,
  nameOf,
  onFilter,
}: {
  title: string;
  rows: Title[];
  empty: string;
  active: boolean;
  nameOf: (title: Title) => string;
  onFilter: () => void;
}): React.ReactNode {
  return (
    <div className="mt-4 border-t pt-4">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold">{title}</h3>
        <button
          type="button"
          className="text-xs font-semibold text-primary"
          onClick={onFilter}
        >
          {active ? 'Ver todos' : 'Filtrar'}
        </button>
      </div>
      {rows.length ? (
        <ul className="mt-2 divide-y">
          {rows.map((titleRow) => (
            <li key={titleRow.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
              <span className="min-w-0">
                <span className="block truncate font-medium">{nameOf(titleRow)}</span>
                <span className="text-xs text-muted">Venceu {formatDue(titleRow.dueDate)}</span>
              </span>
              <span className="shrink-0 font-semibold text-danger">
                {formatCurrency(Number(titleRow.balance))}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 flex items-center gap-2 text-sm text-muted">
          <IconAlertCircle className="size-4 shrink-0" aria-hidden="true" />
          {empty}
        </p>
      )}
    </div>
  );
}

function TitleList({
  title,
  icon: Icon,
  rows,
  nameOf,
  canSettle,
  onSettle,
}: {
  title: string;
  icon: typeof IconCash;
  rows: Title[];
  nameOf: (title: Title) => string;
  canSettle: boolean;
  onSettle: (title: Title) => void;
}): React.ReactNode {
  const [page, setPage] = useState(1);
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const current = Math.min(page, pageCount);
  const start = rows.length === 0 ? 0 : (current - 1) * PAGE_SIZE;
  const visible = rows.slice(start, start + PAGE_SIZE);

  return (
    <Card>
      <h2 className="flex items-center gap-2 border-b px-5 py-4 text-sm font-semibold">
        <Icon className="size-4 text-muted" aria-hidden="true" />
        {title}
        <span className="font-medium text-muted">{rows.length}</span>
      </h2>
      {visible.length ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[36rem] text-sm">
            <thead className="bg-surface-subtle text-xs font-medium uppercase tracking-wide text-muted">
              <tr>
                <th className="px-4 py-3 text-left font-medium">Pessoa</th>
                <th className="px-4 py-3 text-left font-medium">Vencimento</th>
                <th className="px-4 py-3 text-right font-medium">Saldo</th>
                <th className="px-4 py-3 text-left font-medium">Situação</th>
                <th className="px-4 py-3 text-right font-medium">
                  <span className="sr-only">Ação</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => (
                <tr key={row.id} className="border-t transition-colors hover:bg-surface-subtle">
                  <td className="px-4 py-3 align-top">
                    <span className="block font-medium">{nameOf(row)}</span>
                    <span className="text-xs text-muted">
                      de {formatCurrency(Number(row.amount))}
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
                  </td>
                  <td className="px-4 py-3 align-top text-muted">{formatDue(row.dueDate)}</td>
                  <td className="px-4 py-3 text-right align-top font-semibold">
                    {formatCurrency(Number(row.balance))}
                  </td>
                  <td className="px-4 py-3 align-top">
                    <Badge tone={statusTone(row.status)}>{titleStatus(row.status)}</Badge>
                  </td>
                  <td className="px-4 py-3 text-right align-top">
                    {canSettle && (row.status === 'OPEN' || row.status === 'PARTIAL') ? (
                      <Button
                        type="button"
                        variant="secondary"
                        className="min-h-9 px-3"
                        onClick={() => onSettle(row)}
                      >
                        <IconCash className="size-4" aria-hidden="true" />
                        Baixar
                      </Button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="px-5 py-6 text-sm text-muted">Nenhum título neste filtro.</p>
      )}
      {rows.length > PAGE_SIZE ? (
        <div className="flex items-center justify-between gap-3 border-t px-4 py-3 text-xs text-muted">
          <span>
            {start + 1}–{start + visible.length} de {rows.length}
          </span>
          <div className="flex gap-1">
            <Button
              variant="ghost"
              className="min-h-9 px-3"
              disabled={current <= 1}
              onClick={() => setPage(current - 1)}
            >
              <IconChevronLeft className="size-4" aria-hidden="true" />
              Anterior
            </Button>
            <Button
              variant="ghost"
              className="min-h-9 px-3"
              disabled={current >= pageCount}
              onClick={() => setPage(current + 1)}
            >
              Próxima
              <IconChevronRight className="size-4" aria-hidden="true" />
            </Button>
          </div>
        </div>
      ) : null}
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

function dateFromIso(value: string): Date {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year ?? 0, (month ?? 1) - 1, day ?? 1);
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

function diffMoney(incoming: string[], outgoing: string[]): number {
  const units =
    incoming.reduce((sum, value) => sum + moneyUnits(value), 0) -
    outgoing.reduce((sum, value) => sum + moneyUnits(value), 0);
  return units / 10000;
}

function formatDue(value: string): string {
  const [year, month, day] = value.split('-');
  return year && month && day ? `${day}/${month}/${year}` : value;
}

function dayLabel(value: string): { day: string; weekday: string } {
  const date = dateFromIso(value);
  return {
    day: String(date.getDate()).padStart(2, '0'),
    weekday: date.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', ''),
  };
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

function statusTone(status: string): 'neutral' | 'success' | 'warning' | 'danger' {
  if (status === 'PAID') return 'success';
  if (status === 'PARTIAL') return 'warning';
  if (status === 'CANCELED') return 'neutral';
  return 'neutral';
}
