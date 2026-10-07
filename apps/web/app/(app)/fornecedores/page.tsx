'use client';

import { IconBuilding, IconChevronRight, IconPlus } from '@tabler/icons-react';
import Link from 'next/link';
import { useCallback, useMemo, useState } from 'react';

import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/feedback';
import { ListToolbar } from '@/components/ui/list-toolbar';
import { Badge, Card, PageHeader, StickyPageLayout } from '@/components/ui/page';
import { useRenderWindow } from '@/components/ui/render-window';
import { loadSuppliers, supplierResource } from '@/lib/screen-data';
import type { SupplierView } from '@/lib/types';
import { useResource } from '@/lib/use-resource';

export default function SuppliersPage(): React.ReactNode {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('ALL');
  const [kind, setKind] = useState('ALL');
  const loader = useCallback(() => loadSuppliers(), []);
  const { data, error, loading, reload } = useResource(loader, supplierResource);
  const filtered = useMemo(
    () =>
      (data ?? []).filter((supplier) => {
        const term = search.trim().toLocaleLowerCase('pt-BR');
        const matchesTerm =
          !term ||
          [supplier.name, supplier.tradeName, supplier.code, supplier.document, supplier.email]
            .filter(Boolean)
            .some((value) => value?.toLocaleLowerCase('pt-BR').includes(term));
        return (
          matchesTerm &&
          (status === 'ALL' || supplier.status === status) &&
          (kind === 'ALL' || supplier.kind === kind)
        );
      }),
    [data, kind, search, status],
  );
  const { visible, sentinel } = useRenderWindow(filtered);

  return (
    <StickyPageLayout
      header={
        <PageHeader
          title="Fornecedores"
          description="Consulte e mantenha os parceiros de abastecimento da organização."
          actions={
            <Button asChild>
              <Link href="/fornecedores/novo">
                <IconPlus className="size-4" />
                Novo fornecedor
              </Link>
            </Button>
          }
        />
      }
      toolbar={
        <ListToolbar
          searchId="supplier-search"
          searchPlaceholder="Buscar: nome, código, documento, e-mail"
          searchValue={search}
          onSearchChange={setSearch}
          filters={[
            {
              id: 'supplier-kind-filter',
              value: kind,
              onChange: setKind,
              options: [
                { value: 'ALL', label: 'Todos os tipos' },
                { value: 'PERSON', label: 'Pessoa física' },
                { value: 'COMPANY', label: 'Pessoa jurídica' },
              ],
            },
            {
              id: 'supplier-status-filter',
              value: status,
              onChange: setStatus,
              options: [
                { value: 'ALL', label: 'Todos os status' },
                { value: 'ACTIVE', label: 'Ativos' },
                { value: 'INACTIVE', label: 'Inativos' },
                { value: 'BLOCKED', label: 'Bloqueados' },
              ],
            },
          ]}
          count={
            <span aria-live="polite">
              {filtered.length} {filtered.length === 1 ? 'fornecedor' : 'fornecedores'}
            </span>
          }
        />
      }
    >
      <Card>
        {loading ? <LoadingState label="Carregando fornecedores..." /> : null}
        {error ? <ErrorState message={error} onRetry={reload} /> : null}
        {data && !data.length ? (
          <EmptyState
            title="Nenhum fornecedor cadastrado"
            message="Cadastre o primeiro fornecedor para iniciar o fluxo de compras."
            action={
              <Button asChild>
                <Link href="/fornecedores/novo">
                  <IconPlus className="size-4" />
                  Cadastrar fornecedor
                </Link>
              </Button>
            }
          />
        ) : null}
        {data?.length && !filtered.length ? (
          <EmptyState title="Nenhum resultado" message="Revise a busca ou os filtros aplicados." />
        ) : null}
        {filtered.length ? (
          <>
            <div className="divide-y md:hidden">
              {visible.map((supplier) => (
                <Link
                  key={supplier.id}
                  href={`/fornecedores/${encodeURIComponent(supplier.id)}`}
                  className="flex items-start gap-3 p-4 hover:bg-surface-subtle"
                >
                  <span className="rounded-lg bg-primary-soft p-2 text-primary">
                    <IconBuilding className="size-4" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-start justify-between gap-2">
                      <strong className="truncate text-sm">{supplier.name}</strong>
                      <SupplierStatusBadge supplier={supplier} />
                    </span>
                    <span className="mt-1 block text-sm text-muted">
                      {supplier.document || supplier.code || 'Sem documento'}
                    </span>
                    <span className="mt-2 block truncate text-xs text-muted">
                      {supplier.email ??
                        supplier.mobile ??
                        supplier.phone ??
                        'Contato não informado'}
                    </span>
                  </span>
                  <IconChevronRight className="mt-1 size-4 shrink-0 text-muted" aria-hidden="true" />
                </Link>
              ))}
            </div>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[900px] text-left text-sm">
                <thead className="sticky top-0 z-10 bg-surface-subtle text-xs uppercase tracking-wide text-muted">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Fornecedor</th>
                    <th className="px-3 py-2 font-semibold">Tipo/documento</th>
                    <th className="px-3 py-2 font-semibold">Contato</th>
                    <th className="px-3 py-2 font-semibold">Localidade</th>
                    <th className="px-3 py-2 font-semibold">Status</th>
                    <th className="px-3 py-2 text-right font-semibold">Ação</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {visible.map((supplier) => (
                    <tr key={supplier.id} className="hover:bg-surface-subtle">
                      <td className="px-3 py-2">
                        <Link
                          href={`/fornecedores/${encodeURIComponent(supplier.id)}`}
                          className="font-semibold hover:text-primary"
                        >
                          {supplier.name}
                        </Link>
                        <p className="mt-0.5 text-xs text-muted">
                          {supplier.tradeName || supplier.code || 'Sem nome fantasia'}
                        </p>
                      </td>
                      <td className="px-3 py-2">
                        <p>{supplier.kind === 'COMPANY' ? 'Pessoa jurídica' : 'Pessoa física'}</p>
                        <p className="text-muted">{supplier.document ?? 'Não informado'}</p>
                      </td>
                      <td className="px-3 py-2">
                        <p>{supplier.email ?? 'E-mail não informado'}</p>
                        <p className="text-muted">
                          {supplier.mobile ?? supplier.phone ?? 'Telefone não informado'}
                        </p>
                      </td>
                      <td className="px-3 py-2 text-muted">
                        {[supplier.city, supplier.state].filter(Boolean).join(' / ') ||
                          'Não informada'}
                      </td>
                      <td className="px-3 py-2">
                        <SupplierStatusBadge supplier={supplier} />
                      </td>
                      <td className="px-3 py-2 text-right">
                        <Button variant="ghost" asChild className="min-h-9 px-3">
                          <Link
                            href={`/fornecedores/${encodeURIComponent(supplier.id)}`}
                            aria-label={`Abrir fornecedor ${supplier.name}`}
                          >
                            Detalhes
                            <IconChevronRight className="size-4" aria-hidden="true" />
                          </Link>
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : null}
      </Card>
      {sentinel}
    </StickyPageLayout>
  );
}

function SupplierStatusBadge({ supplier }: { supplier: SupplierView }): React.ReactNode {
  return (
    <Badge
      tone={
        supplier.status === 'ACTIVE'
          ? 'success'
          : supplier.status === 'BLOCKED'
            ? 'danger'
            : 'neutral'
      }
    >
      {supplier.status === 'ACTIVE'
        ? 'Ativo'
        : supplier.status === 'BLOCKED'
          ? 'Bloqueado'
          : 'Inativo'}
    </Badge>
  );
}
