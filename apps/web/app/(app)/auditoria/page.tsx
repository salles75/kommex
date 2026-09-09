'use client';

import { Search } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';

import { EmptyState, ErrorState, LoadingState } from '@/components/ui/feedback';
import { Input, Select } from '@/components/ui/fields';
import { Card, PageHeader } from '@/components/ui/page';
import { apiFetch, normalizeAuditEvents } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { useResource } from '@/lib/use-resource';

const ENTITY_TYPES = [
  { value: 'ALL', label: 'Todas as entidades' },
  { value: 'sales_order', label: 'Venda' },
  { value: 'purchase_order', label: 'Compra' },
  { value: 'inventory_movement', label: 'Estoque' },
  { value: 'price_list', label: 'Lista de preço' },
  { value: 'product', label: 'Produto' },
  { value: 'customer', label: 'Cliente' },
];

export default function AuditPage(): React.ReactNode {
  const [search, setSearch] = useState('');
  const [entityType, setEntityType] = useState('ALL');
  const loader = useCallback(async () => {
    const query = new URLSearchParams({ limit: '100' });
    if (entityType !== 'ALL') query.set('entityType', entityType);
    return normalizeAuditEvents(await apiFetch(`audit/events?${query.toString()}`));
  }, [entityType]);
  const { data, error, loading, reload } = useResource(loader);
  const filtered = useMemo(() => {
    const term = search.trim().toLocaleLowerCase('pt-BR');
    return (data?.items ?? []).filter((event) => {
      if (!term) return true;
      return [event.action, event.entityType, event.entityId, event.actorEmail]
        .filter(Boolean)
        .some((value) => value?.toLocaleLowerCase('pt-BR').includes(term));
    });
  }, [data, search]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Auditoria"
        description="Consulta os eventos gravados pela API. Esta tela não calcula indicadores e não substitui um BI."
      />
      <Card>
        <div className="grid gap-3 border-b p-4 sm:p-5 lg:grid-cols-[minmax(16rem,1fr)_16rem_auto] lg:items-end">
          <div>
            <label htmlFor="audit-search" className="mb-1.5 block text-sm font-medium">
              Buscar
            </label>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
              <Input
                id="audit-search"
                type="search"
                className="pl-9"
                placeholder="Ação, entidade, e-mail ou id"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>
          </div>
          <div>
            <label htmlFor="audit-entity" className="mb-1.5 block text-sm font-medium">
              Entidade
            </label>
            <Select
              id="audit-entity"
              value={entityType}
              onChange={(event) => setEntityType(event.target.value)}
            >
              {ENTITY_TYPES.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </div>
          <p className="pb-2 text-sm text-muted" aria-live="polite">
            {filtered.length} {filtered.length === 1 ? 'evento' : 'eventos'}
          </p>
        </div>
        {loading ? <LoadingState label="Carregando auditoria..." /> : null}
        {error ? <ErrorState message={error} onRetry={reload} /> : null}
        {data && !filtered.length && !loading ? (
          <EmptyState
            title="Nenhum evento encontrado"
            message="Os eventos aparecem quando a API grava uma operação auditada, como desconto autorizado ou movimento de estoque."
          />
        ) : null}
        {filtered.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="bg-surface-subtle text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th className="px-5 py-3 font-semibold">Quando</th>
                  <th className="px-5 py-3 font-semibold">Quem</th>
                  <th className="px-5 py-3 font-semibold">Ação</th>
                  <th className="px-5 py-3 font-semibold">Entidade</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {filtered.map((event) => (
                  <tr key={event.id} className="hover:bg-surface-subtle">
                    <td className="px-5 py-4 whitespace-nowrap text-muted">
                      {formatDate(event.createdAt)}
                    </td>
                    <td className="px-5 py-4">{event.actorEmail ?? 'Sistema'}</td>
                    <td className="px-5 py-4 font-medium">{humanizeAuditAction(event.action)}</td>
                    <td className="px-5 py-4">
                      <p>{humanizeEntityType(event.entityType)}</p>
                      {event.entityId ? (
                        <p className="font-mono text-xs text-muted">{event.entityId}</p>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </Card>
    </div>
  );
}

function humanizeAuditAction(action: string): string {
  const labels: Record<string, string> = {
    'sales_order.discount_authorized': 'Desconto autorizado',
    'sales_order.confirmed': 'Venda confirmada',
    'sales_order.canceled': 'Venda cancelada',
    'inventory.moved': 'Estoque movimentado',
    'purchase_order.approved': 'Compra aprovada',
    'purchase_order.received': 'Compra recebida',
    'purchase_order.canceled': 'Compra cancelada',
  };
  return labels[action] ?? action.replaceAll('.', ' · ');
}

function humanizeEntityType(entityType: string): string {
  const labels: Record<string, string> = {
    sales_order: 'Venda',
    purchase_order: 'Compra',
    inventory_movement: 'Movimento de estoque',
    price_list: 'Lista de preço',
    product: 'Produto',
    customer: 'Cliente',
  };
  return labels[entityType] ?? entityType;
}
