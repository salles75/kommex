import type { ReactNode } from 'react';

import { Badge, Card } from '@/components/ui/page';
import { formatCurrency, formatDate, formatNumber, humanizeStatus } from '@/lib/format';

export function returnStatusTone(status: string): 'success' | 'warning' | 'neutral' {
  const normalized = status.toUpperCase();
  if (normalized === 'CONFIRMED') return 'success';
  if (normalized === 'CANCELED' || normalized === 'CANCELLED') return 'neutral';
  return 'warning';
}

export function ReturnItemsCard({
  items,
}: {
  items: Array<{
    id?: string | null;
    productId: string;
    productName: string | null;
    sku: string | null;
    quantity: number;
    lineTotal: number;
  }>;
}): ReactNode {
  return (
    <Card>
      <div className="border-b border-border px-5 py-4 sm:px-6">
        <h2 className="text-lg font-semibold">Itens devolvidos</h2>
      </div>
      <div className="hidden grid-cols-[minmax(0,1.4fr)_8rem_7rem_8rem] gap-3 border-b border-dashed border-border px-6 py-2 text-xs font-medium text-muted sm:grid">
        <span>Produto</span>
        <span>SKU</span>
        <span className="text-right">Quantidade</span>
        <span className="text-right">Valor total</span>
      </div>
      <ul>
        {items.map((item) => (
          <li
            key={item.id ?? item.productId}
            className="grid gap-1 border-b border-dashed border-border px-5 py-4 last:border-b-0 sm:grid-cols-[minmax(0,1.4fr)_8rem_7rem_8rem] sm:items-center sm:gap-3 sm:px-6"
          >
            <p className="font-medium">{item.productName ?? item.productId}</p>
            <p className="text-sm text-muted">{item.sku ?? 'SKU não informado'}</p>
            <p className="tabular-nums sm:text-right">
              <span className="mr-2 text-xs text-muted sm:hidden">Quantidade</span>
              {formatNumber(item.quantity)}
            </p>
            <p className="font-semibold tabular-nums sm:text-right">
              <span className="mr-2 text-xs font-medium text-muted sm:hidden">Total</span>
              {formatCurrency(item.lineTotal)}
            </p>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export function ReturnSummaryCard({
  status,
  originLabel,
  origin,
  warehouse,
  createdAt,
  total,
  hint,
  actions,
}: {
  status: string;
  originLabel: string;
  origin: ReactNode;
  warehouse: string;
  createdAt: string | null;
  total: number;
  hint: string;
  actions?: ReactNode;
}): ReactNode {
  return (
    <Card className="h-fit space-y-5 p-5 sm:p-6 lg:sticky lg:top-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-semibold">Resumo</h2>
        <Badge tone={returnStatusTone(status)}>{humanizeStatus(status)}</Badge>
      </div>
      <dl className="space-y-4 text-sm">
        <div>
          <dt className="text-muted">{originLabel}</dt>
          <dd className="mt-1 font-medium">{origin}</dd>
        </div>
        <div>
          <dt className="text-muted">Depósito</dt>
          <dd className="mt-1 font-medium">{warehouse}</dd>
        </div>
        <div>
          <dt className="text-muted">Criada em</dt>
          <dd className="mt-1">{formatDate(createdAt)}</dd>
        </div>
      </dl>
      <div className="border-t border-dashed border-border pt-4">
        <p className="text-sm text-muted">Valor total</p>
        <p className="mt-1 text-2xl font-semibold tabular-nums">{formatCurrency(total)}</p>
      </div>
      <p className="rounded-xl bg-surface-subtle px-3 py-3 text-sm text-muted">{hint}</p>
      {actions}
    </Card>
  );
}
