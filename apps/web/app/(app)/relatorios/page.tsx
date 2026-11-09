'use client';

import {
  IconAlertTriangle,
  IconCash,
  IconFileSpreadsheet,
  IconPrinter,
  IconReceipt,
  IconShoppingCart,
} from '@tabler/icons-react';
import { useCallback, useState } from 'react';

import { BarChart, ColumnChart, PieChart } from '@/components/reports/report-charts';
import { Button } from '@/components/ui/button';
import { ErrorState, InlineAlert, LoadingState } from '@/components/ui/feedback';
import { Field, Input } from '@/components/ui/fields';
import { Card, PageHeader } from '@/components/ui/page';
import { ApiError, apiFetch } from '@/lib/api';
import { downloadBase64 } from '@/lib/download';
import { formatCurrency, formatNumber } from '@/lib/format';
import { loadReports } from '@/lib/screen-data';
import { useResource } from '@/lib/use-resource';
import { describeFailure } from '@/lib/failure';

type Period = 'today' | 'yesterday' | 'week' | 'custom';

function calendarDate(offset = 0): string {
  const date = new Date();
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() + offset);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

const percentFormat = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  signDisplay: 'exceptZero',
});

export default function ReportsPage(): React.ReactNode {
  const [period, setPeriod] = useState<Period>('today');
  const [date, setDate] = useState(() => calendarDate());
  const span: 1 | 7 = period === 'week' ? 7 : 1;
  const loader = useCallback(() => loadReports(date, span), [date, span]);
  const { data, error, loading, reload } = useResource(loader, {
    key: `screen:reports:${date}:${span}`,
    tags: ['reports'],
  });
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  function choose(next: Period) {
    setPeriod(next);
    if (next === 'today' || next === 'week') setDate(calendarDate());
    if (next === 'yesterday') setDate(calendarDate(-1));
  }

  async function exportExcel() {
    setExporting(true);
    setExportError(null);
    try {
      const file = await apiFetch<{ fileName: string; contentBase64: string }>(
        `reports/export?date=${date}&span=${span}`,
      );
      downloadBase64(file.fileName, file.contentBase64);
    } catch (caught) {
      setExportError(describeFailure(caught, 'Não foi possível exportar o Excel.'));
    } finally {
      setExporting(false);
    }
  }

  const dayLabel = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;
  const comparison =
    data?.sales.changePercent == null
      ? span === 7
        ? 'Os 7 dias anteriores não tiveram faturamento.'
        : 'O dia anterior não teve faturamento.'
      : `${percentFormat.format(data.sales.changePercent)}% em relação ${span === 7 ? 'aos 7 dias anteriores' : 'ao dia anterior'}`;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Relatórios"
        description="Faturamento, ticket e comissões vêm da API. Os gráficos cobrem os 14 dias até o dia escolhido. O estoque abaixo do mínimo é o saldo de agora."
      />
      <Card className="p-3 print:hidden">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-end">
          <div className="flex flex-wrap gap-2">
            <PeriodButton active={period === 'today'} onClick={() => choose('today')}>
              Hoje
            </PeriodButton>
            <PeriodButton active={period === 'yesterday'} onClick={() => choose('yesterday')}>
              Ontem
            </PeriodButton>
            <PeriodButton active={period === 'week'} onClick={() => choose('week')}>
              Últimos 7 dias
            </PeriodButton>
            <PeriodButton active={period === 'custom'} onClick={() => setPeriod('custom')}>
              Personalizado
            </PeriodButton>
          </div>
          <div className="min-w-44">
            <Field id="report-date" label="Dia de referência">
              <Input
                id="report-date"
                type="date"
                value={date}
                onChange={(event) => {
                  setDate(event.target.value);
                  setPeriod('custom');
                }}
              />
            </Field>
          </div>
          <div className="flex flex-wrap gap-2 xl:ml-auto">
            <Button variant="secondary" disabled={exporting} onClick={() => void exportExcel()}>
              <IconFileSpreadsheet className="size-4" />
              {exporting ? 'Exportando...' : 'Excel'}
            </Button>
            <Button variant="secondary" onClick={() => window.print()}>
              <IconPrinter className="size-4" />
              PDF
            </Button>
          </div>
        </div>
      </Card>
      {exportError ? <InlineAlert>{exportError}</InlineAlert> : null}
      {loading ? <LoadingState label="Carregando relatórios..." /> : null}
      {error ? <ErrorState message={error} onRetry={reload} /> : null}
      {data ? (
        <>
          <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Kpi
              icon={IconCash}
              label="Faturamento"
              value={formatCurrency(data.sales.total)}
              detail={comparison}
            />
            <Kpi
              icon={IconShoppingCart}
              label="Vendas confirmadas"
              value={formatNumber(data.sales.confirmedCount)}
              detail={`${formatNumber(data.sales.canceledCount)} canceladas no mesmo período. Inclui reservadas, em separação e enviadas.`}
            />
            <Kpi
              icon={IconReceipt}
              label="Ticket médio"
              value={data.sales.averageTicket == null ? 'Sem venda confirmada' : formatCurrency(data.sales.averageTicket)}
              detail="Faturamento confirmado dividido pela quantidade de vendas confirmadas."
            />
            <Kpi
              icon={IconAlertTriangle}
              label="Alertas de estoque"
              value={formatNumber(data.replenishment.length)}
              detail="Produtos ativos com saldo abaixo do mínimo. Não depende do período."
            />
          </section>
          <div className="grid gap-3 xl:grid-cols-[minmax(0,1.4fr)_minmax(18rem,0.8fr)]">
            <Card className="p-4">
              <h2 className="text-sm font-semibold">Vendas por dia</h2>
              <p className="mt-1 text-xs text-muted">
                14 dias até {dayLabel(date)}. O destaque é o dia de referência. Clique num dia para usá-lo no filtro.
              </p>
              <div className="mt-4">
                <ColumnChart
                  rows={data.charts.salesByDay.map((row) => ({
                    id: row.day,
                    label: dayLabel(row.day),
                    value: row.total,
                  }))}
                  formatValue={formatCurrency}
                  empty="Nenhuma venda nestes 14 dias."
                  activeLabel={dayLabel(date)}
                  onSelect={(day) => {
                    setDate(day);
                    setPeriod('custom');
                  }}
                />
              </div>
            </Card>
            <div className="grid gap-3">
              <Card className="p-4">
                <h2 className="text-sm font-semibold">Vendas por vendedor</h2>
                <p className="mt-1 text-xs text-muted">Nos 14 dias até o dia de referência.</p>
                <div className="mt-3 max-h-64 overflow-y-auto pr-1">
                  <BarChart
                    rows={data.charts.salesBySeller.map((row) => ({ label: row.sellerName, value: row.sales }))}
                    formatValue={formatCurrency}
                    empty="Nenhuma venda de vendedor nestes 14 dias."
                  />
                </div>
              </Card>
              <Card className="p-4">
                <h2 className="text-sm font-semibold">Vendas por categoria</h2>
                <p className="mt-1 text-xs text-muted">Participação nos mesmos 14 dias.</p>
                <div className="mt-3">
                  <PieChart
                    rows={data.charts.salesByCategory.map((row) => ({ label: row.category, value: row.total }))}
                    formatValue={formatCurrency}
                    empty="Nenhuma venda por categoria nestes 14 dias."
                  />
                </div>
              </Card>
            </div>
          </div>
          <div className="grid gap-3 lg:grid-cols-2">
            <Card>
              <h2 className="border-b border-border px-4 py-3 text-sm font-semibold">
                Comissões do dia {dayLabel(date)}
              </h2>
              {data.commissions.length === 0 ? (
                <p className="px-4 py-3 text-sm text-muted">Nenhuma venda confirmada neste dia.</p>
              ) : (
                <div className="max-h-80 overflow-auto">
                  <table className="w-full min-w-[28rem] text-left text-sm">
                    <thead className="sticky top-0 bg-surface text-xs text-muted">
                      <tr>
                        <th className="px-4 py-2 font-medium">Vendedor</th>
                        <th className="px-4 py-2 text-right font-medium">Vendas</th>
                        <th className="px-4 py-2 text-right font-medium">Percentual</th>
                        <th className="px-4 py-2 text-right font-medium">Comissão</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.commissions.map((row) => (
                        <tr key={row.sellerUserId} className="border-t border-dashed border-border">
                          <td className="px-4 py-2">{row.sellerName}</td>
                          <td className="px-4 py-2 text-right tabular-nums">{formatCurrency(row.sales)}</td>
                          <td className="px-4 py-2 text-right tabular-nums">{formatNumber(row.commissionPercent)}%</td>
                          <td className="px-4 py-2 text-right font-semibold tabular-nums">{formatCurrency(row.commission)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
            <Card>
              <h2 className="border-b border-border px-4 py-3 text-sm font-semibold">Produtos abaixo do estoque mínimo</h2>
              {data.replenishment.length === 0 ? (
                <p className="px-4 py-3 text-sm text-muted">Nenhum produto abaixo do mínimo.</p>
              ) : (
                <div className="max-h-80 overflow-auto">
                  <table className="w-full min-w-[28rem] text-left text-sm">
                    <thead className="sticky top-0 bg-surface text-xs text-muted">
                      <tr>
                        <th className="px-4 py-2 font-medium">Produto</th>
                        <th className="px-4 py-2 font-medium">SKU</th>
                        <th className="px-4 py-2 text-right font-medium">Saldo</th>
                        <th className="px-4 py-2 text-right font-medium">Mínimo</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.replenishment.map((row) => (
                        <tr key={row.productId} className="border-t border-dashed border-border">
                          <td className="px-4 py-2">{row.name}</td>
                          <td className="px-4 py-2 text-muted">{row.sku}</td>
                          <td className="px-4 py-2 text-right tabular-nums">{formatNumber(row.quantity)}</td>
                          <td className="px-4 py-2 text-right tabular-nums">{formatNumber(row.minimumStock)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </div>
        </>
      ) : null}
    </div>
  );
}

function PeriodButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}): React.ReactNode {
  return (
    <button
      type="button"
      className={`min-h-11 rounded-full px-4 text-sm font-semibold ${
        active ? 'bg-primary text-on-primary' : 'border border-border bg-surface text-foreground'
      }`}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function Kpi({
  icon: Icon,
  label,
  value,
  detail,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
  detail: string;
}): React.ReactNode {
  return (
    <Card className="p-4">
      <div className="flex items-center gap-2 text-sm text-muted">
        <span className="grid size-8 place-items-center rounded-lg bg-primary-soft text-primary">
          <Icon className="size-4" />
        </span>
        {label}
      </div>
      <p className="mt-3 text-2xl font-semibold tabular-nums">{value}</p>
      <p className="mt-2 text-xs text-muted">{detail}</p>
    </Card>
  );
}
