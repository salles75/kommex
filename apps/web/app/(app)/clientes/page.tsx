'use client';

import { IconChevronRight, IconPlus, IconUsers } from '@tabler/icons-react';
import Link from 'next/link';
import { useCallback, useMemo, useState } from 'react';

import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/feedback';
import { ListToolbar } from '@/components/ui/list-toolbar';
import { Badge, Card, PageHeader, StickyPageLayout } from '@/components/ui/page';
import { customerResource, loadCustomers } from '@/lib/screen-data';
import { useResource } from '@/lib/use-resource';
import { useRenderWindow } from '@/components/ui/render-window';

export default function CustomersPage(): React.ReactNode {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('ALL');
  const [kind, setKind] = useState('ALL');
  const loader = useCallback(() => loadCustomers(), []);
  const { data, error, loading, reload } = useResource(loader, customerResource);
  const filtered = useMemo(
    () =>
      (data ?? []).filter((customer) => {
        const term = search.trim().toLocaleLowerCase('pt-BR');
        const matchesTerm =
          !term ||
          [customer.name, customer.tradeName, customer.code, customer.document, customer.email]
            .filter(Boolean)
            .some((value) => value?.toLocaleLowerCase('pt-BR').includes(term));
        return (
          matchesTerm &&
          (status === 'ALL' || customer.status === status) &&
          (kind === 'ALL' || customer.kind === kind)
        );
      }),
    [data, kind, search, status],
  );
  const { visible, sentinel } = useRenderWindow(filtered);

  return (
    <StickyPageLayout
      header={
        <PageHeader
          title="Clientes"
          actions={
            <Button asChild>
              <Link href="/clientes/novo">
                <IconPlus className="size-4" />
                Novo cliente
              </Link>
            </Button>
          }
        />
      }
      toolbar={
        <ListToolbar
          searchId="customer-search"
          searchPlaceholder="Buscar: nome, código, documento, e-mail"
          searchValue={search}
          onSearchChange={setSearch}
          filters={[
            {
              id: 'customer-kind-filter',
              value: kind,
              onChange: setKind,
              options: [
                { value: 'ALL', label: 'Todos os tipos' },
                { value: 'PERSON', label: 'Pessoa física' },
                { value: 'COMPANY', label: 'Pessoa jurídica' },
              ],
            },
            {
              id: 'customer-status-filter',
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
              {filtered.length} {filtered.length === 1 ? 'cliente' : 'clientes'}
            </span>
          }
        />
      }
    >
      <Card>
        {loading ? <LoadingState label="Carregando clientes..." /> : null}
        {error ? <ErrorState message={error} onRetry={reload} /> : null}
        {data && !data.length ? (
          <EmptyState
            title="Nenhum cliente cadastrado"
            message="Cadastre o primeiro cliente para iniciar sua operação comercial."
            action={
              <Button asChild>
                <Link href="/clientes/novo">
                  <IconPlus className="size-4" />
                  Cadastrar cliente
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
              {visible.map((customer) => (
                <Link
                  key={customer.id}
                  href={`/clientes/${customer.id}`}
                  className="flex items-start gap-3 p-4 hover:bg-surface-subtle"
                >
                  <span className="rounded-lg bg-primary-soft p-2 text-primary">
                    <IconUsers className="size-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-start justify-between gap-2">
                      <strong className="truncate text-sm">{customer.name}</strong>
                      <Badge
                        tone={
                          customer.status === 'ACTIVE'
                            ? 'success'
                            : customer.status === 'BLOCKED'
                              ? 'danger'
                              : 'neutral'
                        }
                      >
                        {customer.status === 'ACTIVE'
                          ? 'Ativo'
                          : customer.status === 'BLOCKED'
                            ? 'Bloqueado'
                            : 'Inativo'}
                      </Badge>
                    </span>
                    <span className="mt-1 block text-sm text-muted">
                      {customer.document || customer.code || 'Sem documento'}
                    </span>
                    <span className="mt-2 block truncate text-xs text-muted">
                      {customer.email ??
                        customer.mobile ??
                        customer.phone ??
                        'Contato não informado'}
                    </span>
                  </span>
                  <IconChevronRight className="mt-1 size-4 shrink-0 text-muted" />
                </Link>
              ))}
            </div>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[900px] text-left text-sm">
                <thead className="sticky top-0 z-10 bg-surface-subtle text-xs uppercase tracking-wide text-muted">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Cliente</th>
                    <th className="px-3 py-2 font-semibold">Tipo/documento</th>
                    <th className="px-3 py-2 font-semibold">Contato</th>
                    <th className="px-3 py-2 font-semibold">Localidade</th>
                    <th className="px-3 py-2 font-semibold">Status</th>
                    <th className="px-3 py-2 text-right font-semibold">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {visible.map((customer) => (
                    <tr key={customer.id} className="hover:bg-surface-subtle">
                      <td className="px-3 py-2">
                        <Link
                          className="font-semibold hover:text-primary"
                          href={`/clientes/${customer.id}`}
                        >
                          {customer.name}
                        </Link>
                        <p className="mt-0.5 text-xs text-muted">
                          {customer.tradeName || customer.code || 'Sem nome fantasia'}
                        </p>
                      </td>
                      <td className="px-3 py-2">
                        <p>{customer.kind === 'COMPANY' ? 'Pessoa jurídica' : 'Pessoa física'}</p>
                        <p className="text-muted">{customer.document ?? 'Não informado'}</p>
                      </td>
                      <td className="px-3 py-2">
                        <p>{customer.email ?? 'E-mail não informado'}</p>
                        <p className="text-muted">
                          {customer.mobile ?? customer.phone ?? 'Telefone não informado'}
                        </p>
                      </td>
                      <td className="px-3 py-2 text-muted">
                        {[customer.city, customer.state].filter(Boolean).join(' / ') ||
                          'Não informada'}
                      </td>
                      <td className="px-3 py-2">
                        <Badge
                          tone={
                            customer.status === 'ACTIVE'
                              ? 'success'
                              : customer.status === 'BLOCKED'
                                ? 'danger'
                                : 'neutral'
                          }
                        >
                          {customer.status === 'ACTIVE'
                            ? 'Ativo'
                            : customer.status === 'BLOCKED'
                              ? 'Bloqueado'
                              : 'Inativo'}
                        </Badge>
                      </td>
                      <td className="px-3 py-2 text-right">
                        <Button variant="ghost" asChild className="min-h-9 px-3">
                          <Link
                            href={`/clientes/${customer.id}`}
                            aria-label={`Abrir cliente ${customer.name}`}
                          >
                            Detalhes
                            <IconChevronRight className="size-4" />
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
