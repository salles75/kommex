'use client';

import { useCallback, useState } from 'react';

import { ErrorState, LoadingState } from '@/components/ui/feedback';
import { Field, Input } from '@/components/ui/fields';
import { Card, PageHeader } from '@/components/ui/page';
import { formatCurrency } from '@/lib/format';
import { loadReports } from '@/lib/screen-data';
import { useResource } from '@/lib/use-resource';

export default function ReportsPage(): React.ReactNode {
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const loader = useCallback(() => loadReports(date), [date]);
  const { data, error, loading } = useResource(loader, {
    key: `screen:reports:${date}`,
    tags: ['reports'],
  });

  return (
    <div className="space-y-4">
      <PageHeader
        title="Relatórios"
        description="Vendas do dia, comissão dos vendedores e lista do que está abaixo do mínimo."
      />
      <Field id="report-date" label="Dia">
        <Input
          id="report-date"
          type="date"
          value={date}
          onChange={(event) => setDate(event.target.value)}
        />
      </Field>
      {loading ? <LoadingState label="Carregando relatórios..." /> : null}
      {error ? <ErrorState message={error} /> : null}
      {data ? (
        <>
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
