'use client';

import { useCallback, useMemo, useState } from 'react';

import { FilterField, FilterSearch } from '@/components/reports/filter-controls';
import { PeriodFilter, calendarDate } from '@/components/reports/period-filter';
import { ReportExport } from '@/components/reports/report-export';
import { ReportsNav } from '@/components/reports/reports-nav';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/feedback';
import { Card, PageHeader } from '@/components/ui/page';
import { formatCalendarDate, formatNumber } from '@/lib/format';
import { searchByKeywords } from '@/lib/product-search';
import { loadStockReport, type StockReportRow } from '@/lib/screen-data';
import { useResource } from '@/lib/use-resource';

const movementLabel: Record<string, string> = {
  RECEIPT: 'Compra',
  SALE: 'Venda',
  TRANSFER: 'Transferência',
  ADJUSTMENT: 'Ajuste',
  RETURN_SALE: 'Devolução de venda',
  RETURN_PURCHASE: 'Devolução ao fornecedor',
};

export default function StockReportPage(): React.ReactNode {
  const [from, setFrom] = useState(() => calendarDate(-6));
  const [to, setTo] = useState(() => calendarDate());
  const [search, setSearch] = useState('');
  const loader = useCallback(() => loadStockReport(from, to), [from, to]);
  const cache = useMemo(
    () => ({ key: `screen:reports:stock:${from}:${to}`, tags: ['reports'] }),
    [from, to],
  );
  const { data, error, loading, reload } = useResource(loader, cache);
  const rows = useMemo(
    () => searchByKeywords(data?.rows ?? [], search, (row) => [row.name, row.sku]),
    [data?.rows, search],
  );

  return (
    <div className="space-y-4">
      <PageHeader
        title="Estoque"
        description="A quantidade é o saldo de agora. Entradas e saídas são do período escolhido."
        actions={<ReportExport path="stock" query={{ from, to }} />}
      />
      <ReportsNav />
      <Card className="space-y-3 p-3 sm:p-4">
        <PeriodFilter from={from} to={to} onChange={(nextFrom, nextTo) => { setFrom(nextFrom); setTo(nextTo); }} />
        <FilterField id="stock-report-search" label="Produto" className="w-full max-w-xs">
          <FilterSearch
            id="stock-report-search"
            value={search}
            placeholder="Nome ou SKU"
            onChange={(event) => setSearch(event.target.value)}
          />
        </FilterField>
      </Card>
      {loading ? <LoadingState label="Carregando o relatório de estoque" /> : null}
      {error ? <ErrorState message={error} onRetry={reload} /> : null}
      {data ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Metric label="Quantidade agora" value={formatNumber(data.quantity)} />
            <Metric label="Produtos com saldo" value={formatNumber(data.productCount)} />
            <Metric label="Entradas" value={formatNumber(data.inbound)} />
            <Metric label="Saídas" value={formatNumber(data.outbound)} />
          </div>
          <Card className="overflow-hidden">
            <header className="border-b border-border px-4 py-3">
              <h2 className="font-semibold">Por tipo de movimento</h2>
              <p className="mt-0.5 text-xs text-muted">
                De {formatCalendarDate(data.from)} até {formatCalendarDate(data.to)}. Movimento líquido: {signed(data.net)}.
              </p>
            </header>
            {data.byType.length === 0 ? (
              <EmptyState title="Nenhum movimento no período" message="Compras, vendas, ajustes e transferências deste intervalo aparecem aqui." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[480px] text-left text-sm">
                  <thead className="bg-surface-subtle text-xs font-medium uppercase tracking-wide text-muted">
                    <tr>
                      <th className="px-3 py-2">Tipo</th>
                      <th className="px-3 py-2 text-right">Entrou</th>
                      <th className="px-3 py-2 text-right">Saiu</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {data.byType.map((row) => (
                      <tr key={row.type} className="hover:bg-surface-subtle">
                        <td className="px-3 py-2">{movementLabel[row.type] ?? row.type}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatNumber(row.inbound)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatNumber(row.outbound)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
          <Card className="overflow-hidden">
            <header className="border-b border-border px-4 py-3">
              <h2 className="font-semibold">Por produto</h2>
            </header>
            {rows.length === 0 ? (
              <EmptyState
                title={search ? 'Nenhum produto encontrado' : 'Nenhum produto no relatório'}
                message={search ? 'A busca olha nome e SKU da lista já carregada.' : 'Produtos ativos, com saldo ou com movimento neste período aparecem aqui.'}
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] text-left text-sm">
                  <thead className="bg-surface-subtle text-xs font-medium uppercase tracking-wide text-muted">
                    <tr>
                      <th className="px-3 py-2">Produto</th>
                      <th className="px-3 py-2 text-right">Saldo agora</th>
                      <th className="px-3 py-2 text-right">Entrou</th>
                      <th className="px-3 py-2 text-right">Saiu</th>
                      <th className="px-3 py-2 text-right">Movimento</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {rows.map((row) => (
                      <ProductRow key={row.productId} row={row} />
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
          <Card className="overflow-hidden">
            <header className="border-b border-border px-4 py-3">
              <h2 className="font-semibold">Abaixo do mínimo</h2>
              <p className="mt-0.5 text-xs text-muted">Usa o saldo de agora. Não cria compra nem transferência.</p>
            </header>
            {data.belowMinimum.length === 0 ? (
              <EmptyState title="Nada abaixo do mínimo" message="Produtos com saldo menor que o mínimo cadastrado aparecem aqui." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[560px] text-left text-sm">
                  <thead className="bg-surface-subtle text-xs font-medium uppercase tracking-wide text-muted">
                    <tr>
                      <th className="px-3 py-2">Produto</th>
                      <th className="px-3 py-2 text-right">Saldo</th>
                      <th className="px-3 py-2 text-right">Mínimo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {data.belowMinimum.map((row) => (
                      <tr key={row.productId} className="hover:bg-surface-subtle">
                        <td className="px-3 py-2">
                          <p className="font-medium">{row.name}</p>
                          <p className="text-xs text-muted">{row.sku}</p>
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatNumber(row.quantity)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatNumber(row.minimumStock)}</td>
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

function ProductRow({ row }: { row: StockReportRow }): React.ReactNode {
  return (
    <tr className="hover:bg-surface-subtle">
      <td className="px-3 py-2">
        <p className="font-medium">{row.name}</p>
        <p className="text-xs text-muted">{row.sku}</p>
      </td>
      <td className="px-3 py-2 text-right tabular-nums">{formatNumber(row.quantity)}</td>
      <td className="px-3 py-2 text-right tabular-nums">{formatNumber(row.inbound)}</td>
      <td className="px-3 py-2 text-right tabular-nums">{formatNumber(row.outbound)}</td>
      <td className="px-3 py-2 text-right tabular-nums">{signed(row.net)}</td>
    </tr>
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

function signed(value: number): string {
  const text = formatNumber(value);
  return value > 0 ? `+${text}` : text;
}
