'use client';

import { useCallback, useMemo, useState } from 'react';

import { EmptyState, ErrorState, LoadingState } from '@/components/ui/feedback';
import { ListToolbar } from '@/components/ui/list-toolbar';
import { Card, PageHeader, StickyPageLayout } from '@/components/ui/page';
import { describeAuditEvent } from '@/lib/audit-label';
import { formatDate } from '@/lib/format';
import { loadAudit } from '@/lib/screen-data';
import { useResource } from '@/lib/use-resource';

const ENTITY_TYPES = [
  { value: 'ALL', label: 'Todas as entidades' },
  { value: 'sales_order', label: 'Venda' },
  { value: 'purchase_order', label: 'Compra' },
  { value: 'inventory_movement', label: 'Estoque' },
  { value: 'cash_session', label: 'Caixa' },
  { value: 'price_list', label: 'Lista de preço' },
  { value: 'product', label: 'Produto' },
  { value: 'customer', label: 'Cliente' },
  { value: 'supplier', label: 'Fornecedor' },
  { value: 'fiscal_document', label: 'Nota' },
];

export default function AuditPage(): React.ReactNode {
  const [search, setSearch] = useState('');
  const [entityType, setEntityType] = useState('ALL');
  const loader = useCallback(() => loadAudit(entityType), [entityType]);
  const { data, error, loading, reload } = useResource(loader, {
    key: `screen:audit:${entityType}`,
    tags: ['audit'],
  });
  const filtered = useMemo(() => {
    const term = search.trim().toLocaleLowerCase('pt-BR');
    return (data?.items ?? []).filter((event) => {
      if (!term) return true;
      const described = describeAuditEvent(event);
      return [described.title, described.detail, event.actorEmail]
        .filter(Boolean)
        .some((value) => value?.toLocaleLowerCase('pt-BR').includes(term));
    });
  }, [data, search]);

  return (
    <StickyPageLayout
      header={
        <PageHeader title="Auditoria" />
      }
      toolbar={
        <ListToolbar
          searchId="audit-search"
          searchPlaceholder="Buscar o que aconteceu ou quem fez"
          searchValue={search}
          onSearchChange={setSearch}
          filters={[
            {
              id: 'audit-entity-filter',
              value: entityType,
              onChange: setEntityType,
              options: ENTITY_TYPES,
              className: 'w-[13.5rem] max-w-full shrink-0',
            },
          ]}
          count={
            <span aria-live="polite">
              {filtered.length} {filtered.length === 1 ? 'evento' : 'eventos'}
            </span>
          }
        />
      }
    >
      <Card>
        {loading ? <LoadingState label="Carregando auditoria..." /> : null}
        {error ? <ErrorState message={error} onRetry={reload} /> : null}
        {data && !filtered.length && !loading ? (
          <EmptyState
            title="Nenhum evento encontrado"
            message="Os eventos aparecem quando o sistema registra uma operação, como desconto autorizado ou movimento de estoque."
          />
        ) : null}
        {filtered.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="sticky top-0 z-10 bg-surface-subtle text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th className="px-5 py-3 font-semibold">Quando</th>
                  <th className="px-5 py-3 font-semibold">Quem</th>
                  <th className="px-5 py-3 font-semibold">O que aconteceu</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {filtered.map((event) => {
                  const described = describeAuditEvent(event);
                  return (
                  <tr key={event.id} className="hover:bg-surface-subtle">
                    <td className="px-5 py-4 whitespace-nowrap text-muted">
                      {formatDate(event.createdAt)}
                    </td>
                    <td className="px-5 py-4">{event.actorEmail ?? 'Sistema'}</td>
                    <td className="px-5 py-4">
                      <p className="font-medium">{described.title}</p>
                      {described.detail ? <p className="text-xs text-muted">{described.detail}</p> : null}
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}
      </Card>
    </StickyPageLayout>
  );
}

