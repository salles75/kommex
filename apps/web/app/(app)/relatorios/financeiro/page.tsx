'use client';

import { useCallback, useMemo, useState } from 'react';

import { PeriodFilter, calendarDate } from '@/components/reports/period-filter';
import { ReportExport } from '@/components/reports/report-export';
import { ReportsNav } from '@/components/reports/reports-nav';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/feedback';
import { Card, PageHeader } from '@/components/ui/page';
import { formatCalendarDate, formatCurrency, formatNumber } from '@/lib/format';
import { loadSalesReport } from '@/lib/screen-data';
import { useResource } from '@/lib/use-resource';

export default function FinanceReportPage(): React.ReactNode {
  const [from, setFrom] = useState(() => calendarDate(-6));
  const [to, setTo] = useState(() => calendarDate());
  const loader = useCallback(() => loadSalesReport(from, to), [from, to]);
  const cache = useMemo(
    () => ({ key: `screen:reports:sales:${from}:${to}`, tags: ['reports'] }),
    [from, to],
  );
  const { data, error, loading, reload } = useResource(loader, cache);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Financeiro"
        description="Vendas confirmadas, valores e o que cada funcionário vendeu no período."
        actions={<ReportExport path="sales" query={{ from, to }} />}
      />
      <ReportsNav />
      <Card className="p-3 sm:p-4">
        <PeriodFilter from={from} to={to} onChange={(nextFrom, nextTo) => { setFrom(nextFrom); setTo(nextTo); }} />
      </Card>
      {loading ? <LoadingState label="Carregando o relatório financeiro" /> : null}
      {error ? <ErrorState message={error} onRetry={reload} /> : null}
      {data ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Metric label="Faturamento" value={formatCurrency(data.total)} />
            <Metric label="Vendas" value={formatNumber(data.confirmedCount)} />
            <Metric label="Ticket médio" value={data.averageTicket == null ? '—' : formatCurrency(data.averageTicket)} />
            <Metric label="Canceladas" value={formatNumber(data.canceledCount)} />
          </div>
          <Card className="overflow-hidden">
            <header className="border-b border-border px-4 py-3">
              <h2 className="font-semibold">Por dia</h2>
            </header>
            {data.byDay.every((row) => row.orders === 0) ? (
              <EmptyState title="Nenhuma venda no período" message="As vendas confirmadas deste intervalo aparecem aqui." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[480px] text-left text-sm">
                  <thead className="bg-surface-subtle text-xs font-medium uppercase tracking-wide text-muted">
                    <tr>
                      <th className="px-3 py-2">Dia</th>
                      <th className="px-3 py-2 text-right">Pedidos</th>
                      <th className="px-3 py-2 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {data.byDay.filter((row) => row.orders > 0).map((row) => (
                      <tr key={row.day} className="hover:bg-surface-subtle">
                        <td className="px-3 py-2">{formatCalendarDate(row.day)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatNumber(row.orders)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatCurrency(row.total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
          <Card className="overflow-hidden">
            <header className="border-b border-border px-4 py-3">
              <h2 className="font-semibold">Por funcionário</h2>
            </header>
            {data.bySeller.length === 0 ? (
              <EmptyState title="Nenhuma venda atribuída" message="Quando uma venda confirmada tiver vendedor, ela entra nesta lista." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-left text-sm">
                  <thead className="bg-surface-subtle text-xs font-medium uppercase tracking-wide text-muted">
                    <tr>
                      <th className="px-3 py-2">Funcionário</th>
                      <th className="px-3 py-2 text-right">Pedidos</th>
                      <th className="px-3 py-2 text-right">Vendas</th>
                      <th className="px-3 py-2 text-right">Comissão</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {data.bySeller.map((row) => (
                      <tr key={`${row.sellerUserId ?? 'none'}-${row.commissionPercent}`} className="hover:bg-surface-subtle">
                        <td className="px-3 py-2 font-medium">{row.sellerName}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatNumber(row.orders)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatCurrency(row.sales)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {row.commissionPercent === 0 ? '—' : `${formatCurrency(row.commission)} (${formatPercent(row.commissionPercent)})`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      ) : null}
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }): React.ReactNode {
  return (
    <Card className="p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-muted">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
    </Card>
  );
}

function formatPercent(value: number): string {
  return `${String(value).replace('.', ',')}%`;
}
