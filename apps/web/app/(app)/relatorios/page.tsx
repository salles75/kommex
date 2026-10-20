'use client';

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

export default function ReportsPage(): React.ReactNode {
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const loader = useCallback(() => loadReports(date), [date]);
  const { data, error, loading } = useResource(loader, {
    key: `screen:reports:${date}`,
    tags: ['reports'],
  });
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  async function exportExcel() {
    setExporting(true);
    setExportError(null);
    try {
      const file = await apiFetch<{ fileName: string; contentBase64: string }>(
        `reports/export?date=${date}`,
      );
      downloadBase64(file.fileName, file.contentBase64);
    } catch (caught) {
      setExportError(caught instanceof ApiError ? caught.message : 'Não foi possível exportar o Excel.');
    } finally {
      setExporting(false);
    }
  }

  const dayLabel = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Relatórios"
        description="Vendas, comissões e estoque abaixo do mínimo. Os gráficos usam os mesmos números, nos 14 dias até o dia escolhido."
        actions={
          <Button className="whitespace-nowrap" variant="secondary" disabled={exporting} onClick={() => void exportExcel()}>
            {exporting ? 'Exportando...' : 'Exportar Excel'}
          </Button>
        }
      />
      {exportError ? <InlineAlert>{exportError}</InlineAlert> : null}
      <div className="max-w-xs">
      <Field
        id="report-date"
        label="Dia"
        info="Os cartões de venda, ticket e itens são deste dia. O gráfico de vendas por dia mostra os 14 dias que terminam nele, com esse dia em destaque."
      >
        <Input
          id="report-date"
          type="date"
          value={date}
          onChange={(event) => setDate(event.target.value)}
        />
      </Field>
      </div>
      {loading ? <LoadingState label="Carregando relatórios..." /> : null}
      {error ? <ErrorState message={error} /> : null}
      {data ? (
        <>
          <div className="grid gap-3 lg:grid-cols-2">
            <Card className="p-4 lg:col-span-2">
              <div>
                <h2 className="text-sm font-semibold">Vendas por dia</h2>
                <p className="mt-1 text-xs text-muted">
                  Cada coluna é o total vendido naquele dia. A coluna em destaque é o dia escolhido acima.
                </p>
              </div>
              <div className="mt-4">
                <ColumnChart
                  rows={data.charts.salesByDay.map((row) => ({ label: dayLabel(row.day), value: row.total }))}
                  formatValue={formatCurrency}
                  empty="Nenhuma venda nestes 14 dias."
                  activeLabel={dayLabel(date)}
                />
              </div>
            </Card>
            <Card className="p-4">
              <h2 className="text-sm font-semibold">Vendas por vendedor</h2>
              <div className="mt-3">
                <BarChart
                  rows={data.charts.salesBySeller.map((row) => ({ label: row.sellerName, value: row.sales }))}
                  formatValue={formatCurrency}
                  empty="Nenhuma venda de vendedor nestes 14 dias."
                />
              </div>
            </Card>
            <Card className="p-4">
              <h2 className="text-sm font-semibold">Vendas por categoria</h2>
              <div className="mt-3">
                <PieChart
                  rows={data.charts.salesByCategory.map((row) => ({ label: row.category, value: row.total }))}
                  formatValue={formatCurrency}
                  empty="Nenhuma venda por categoria nestes 14 dias."
                />
              </div>
            </Card>
            <Card className="p-4">
              <h2 className="text-sm font-semibold">Abaixo do mínimo</h2>
              <div className="mt-3">
                <BarChart
                  rows={data.replenishment.slice(0, 8).map((row) => ({
                    label: `${row.name} · mín. ${formatNumber(row.minimumStock)}`,
                    value: row.quantity,
                  }))}
                  formatValue={formatNumber}
                  empty="Nenhum produto abaixo do mínimo."
                />
              </div>
            </Card>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <Card className="p-5">
              <p className="text-sm text-muted">Vendas confirmadas</p>
              <p className="mt-2 text-2xl font-semibold">{data.sales.confirmedCount}</p>
            </Card>
            <Card className="p-5">
              <p className="text-sm text-muted">Vendas canceladas</p>
              <p className="mt-2 text-2xl font-semibold">{data.sales.canceledCount}</p>
            </Card>
            <Card className="p-5">
              <p className="text-sm text-muted">Total confirmado</p>
              <p className="mt-2 text-2xl font-semibold">{formatCurrency(data.sales.total)}</p>
            </Card>
          </div>
          <Card>
            <h2 className="border-b px-4 py-3 text-sm font-semibold">Comissões do dia</h2>
            <ul className="divide-y">
              {data.commissions.length === 0 ? (
                <li className="px-4 py-3 text-sm text-muted">
                  Nenhuma venda confirmada neste dia.
                </li>
              ) : (
                data.commissions.map((row) => (
                  <li key={row.sellerUserId} className="px-4 py-3 text-sm">
                    {row.sellerName} · vendas {formatCurrency(row.sales)} ·{' '}
                    {row.commissionPercent}% · comissão {formatCurrency(row.commission)}
                  </li>
                ))
              )}
            </ul>
          </Card>
          <Card>
            <h2 className="border-b px-4 py-3 text-sm font-semibold">Abaixo do mínimo</h2>
            <ul className="divide-y">
              {data.replenishment.map((row) => (
                <li key={row.productId} className="px-4 py-3 text-sm">
                  {row.name} ({row.sku}) · saldo {row.quantity} · mínimo {row.minimumStock}
                </li>
              ))}
            </ul>
          </Card>
        </>
      ) : null}
    </div>
  );
}
