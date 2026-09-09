'use client';

import { ChevronRight, Plus, Search, Users } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useMemo, useState } from 'react';

import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/feedback';
import { Input, Select } from '@/components/ui/fields';
import { Badge, Card, PageHeader } from '@/components/ui/page';
import { apiFetch, normalizeCustomers } from '@/lib/api';
import { useResource } from '@/lib/use-resource';

export default function CustomersPage(): React.ReactNode {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('ALL');
  const [kind, setKind] = useState('ALL');
  const loader = useCallback(async () => normalizeCustomers(await apiFetch('customers')), []);
  const { data, error, loading, reload } = useResource(loader);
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

  return (
    <div className="space-y-6">
      <PageHeader
        title="Clientes"
        description="Consulte, filtre e mantenha a base comercial da organização."
        actions={
          <Button asChild>
            <Link href="/clientes/novo">
              <Plus className="size-4" />
              Novo cliente
            </Link>
          </Button>
        }
      />
      <Card>
        <div className="grid gap-3 border-b p-4 sm:p-5 lg:grid-cols-[minmax(16rem,1fr)_14rem_14rem_auto] lg:items-end">
          <div>
            <label htmlFor="customer-search" className="mb-1.5 block text-sm font-medium">
              Buscar
            </label>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
              <Input
                id="customer-search"
                type="search"
                className="pl-9"
                placeholder="Nome, código, documento ou e-mail"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>
          </div>
          <div>
            <label htmlFor="customer-kind-filter" className="mb-1.5 block text-sm font-medium">
              Tipo
            </label>
            <Select
              id="customer-kind-filter"
              value={kind}
              onChange={(event) => setKind(event.target.value)}
            >
              <option value="ALL">Todos os tipos</option>
              <option value="PERSON">Pessoa física</option>
              <option value="COMPANY">Pessoa jurídica</option>
            </Select>
          </div>
          <div>
            <label htmlFor="customer-status-filter" className="mb-1.5 block text-sm font-medium">
              Status
            </label>
            <Select
              id="customer-status-filter"
              value={status}
              onChange={(event) => setStatus(event.target.value)}
            >
              <option value="ALL">Todos os status</option>
              <option value="ACTIVE">Ativos</option>
              <option value="INACTIVE">Inativos</option>
              <option value="BLOCKED">Bloqueados</option>
            </Select>
          </div>
          <p className="pb-2 text-sm text-muted" aria-live="polite">
            {filtered.length} {filtered.length === 1 ? 'cliente' : 'clientes'}
          </p>
        </div>
        {loading ? <LoadingState label="Carregando clientes..." /> : null}
        {error ? <ErrorState message={error} onRetry={reload} /> : null}
        {data && !data.length ? (
          <EmptyState
            title="Nenhum cliente cadastrado"
            message="Cadastre o primeiro cliente para iniciar sua operação comercial."
            action={
              <Button asChild>
                <Link href="/clientes/novo">
                  <Plus className="size-4" />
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
              {filtered.map((customer) => (
                <Link
                  key={customer.id}
                  href={`/clientes/${customer.id}`}
                  className="flex items-start gap-3 p-4 hover:bg-surface-subtle"
                >
                  <span className="rounded-lg bg-primary-soft p-2 text-primary">
                    <Users className="size-4" />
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
                  <ChevronRight className="mt-1 size-4 shrink-0 text-muted" />
                </Link>
              ))}
            </div>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[900px] text-left text-sm">
                <thead className="bg-surface-subtle text-xs uppercase tracking-wide text-muted">
                  <tr>
                    <th className="px-5 py-3 font-semibold">Cliente</th>
                    <th className="px-5 py-3 font-semibold">Tipo/documento</th>
                    <th className="px-5 py-3 font-semibold">Contato</th>
                    <th className="px-5 py-3 font-semibold">Localidade</th>
                    <th className="px-5 py-3 font-semibold">Status</th>
                    <th className="px-5 py-3 text-right font-semibold">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {filtered.map((customer) => (
                    <tr key={customer.id} className="hover:bg-surface-subtle">
                      <td className="px-5 py-4">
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
                      <td className="px-5 py-4">
                        <p>{customer.kind === 'COMPANY' ? 'Pessoa jurídica' : 'Pessoa física'}</p>
                        <p className="text-muted">{customer.document ?? 'Não informado'}</p>
                      </td>
                      <td className="px-5 py-4">
                        <p>{customer.email ?? 'E-mail não informado'}</p>
                        <p className="text-muted">
                          {customer.mobile ?? customer.phone ?? 'Telefone não informado'}
                        </p>
                      </td>
                      <td className="px-5 py-4 text-muted">
                        {[customer.city, customer.state].filter(Boolean).join(' / ') ||
                          'Não informada'}
                      </td>
                      <td className="px-5 py-4">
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
                      <td className="px-5 py-4 text-right">
                        <Button variant="ghost" asChild className="min-h-9 px-3">
                          <Link
                            href={`/clientes/${customer.id}`}
                            aria-label={`Abrir cliente ${customer.name}`}
                          >
                            Detalhes
                            <ChevronRight className="size-4" />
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
    </div>
  );
}
