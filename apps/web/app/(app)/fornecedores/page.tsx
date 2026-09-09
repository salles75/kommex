'use client';

import { Building2, ChevronRight, Plus, Search } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useMemo, useState } from 'react';

import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/feedback';
import { Input, Select } from '@/components/ui/fields';
import { Badge, Card, PageHeader } from '@/components/ui/page';
import { apiFetch, normalizeSuppliers } from '@/lib/api';
import type { SupplierView } from '@/lib/types';
import { useResource } from '@/lib/use-resource';

export default function SuppliersPage(): React.ReactNode {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('ALL');
  const [kind, setKind] = useState('ALL');
  const loader = useCallback(async () => normalizeSuppliers(await apiFetch('suppliers')), []);
  const { data, error, loading, reload } = useResource(loader);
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

  return (
    <div className="space-y-6">
      <PageHeader
        title="Fornecedores"
        description="Consulte e mantenha os parceiros de abastecimento da organização."
        actions={
          <Button asChild>
            <Link href="/fornecedores/novo">
              <Plus className="size-4" />
              Novo fornecedor
            </Link>
          </Button>
        }
      />
      <Card>
        <div className="grid gap-3 border-b p-4 sm:p-5 lg:grid-cols-[minmax(16rem,1fr)_14rem_14rem_auto] lg:items-end">
          <div>
            <label htmlFor="supplier-search" className="mb-1.5 block text-sm font-medium">
              Buscar
            </label>
            <div className="relative">
              <Search
                className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
                aria-hidden="true"
              />
              <Input
                id="supplier-search"
                type="search"
                className="pl-9"
                placeholder="Nome, código, documento ou e-mail"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>
          </div>
          <div>
            <label htmlFor="supplier-kind-filter" className="mb-1.5 block text-sm font-medium">
              Tipo
            </label>
            <Select
              id="supplier-kind-filter"
              value={kind}
              onChange={(event) => setKind(event.target.value)}
            >
              <option value="ALL">Todos os tipos</option>
              <option value="PERSON">Pessoa física</option>
              <option value="COMPANY">Pessoa jurídica</option>
            </Select>
          </div>
          <div>
            <label htmlFor="supplier-status-filter" className="mb-1.5 block text-sm font-medium">
              Status
            </label>
            <Select
              id="supplier-status-filter"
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
            {filtered.length} {filtered.length === 1 ? 'fornecedor' : 'fornecedores'}
          </p>
        </div>

        {loading ? <LoadingState label="Carregando fornecedores..." /> : null}
        {error ? <ErrorState message={error} onRetry={reload} /> : null}
        {data && !data.length ? (
          <EmptyState
            title="Nenhum fornecedor cadastrado"
            message="Cadastre o primeiro fornecedor para iniciar o fluxo de compras."
            action={
              <Button asChild>
                <Link href="/fornecedores/novo">
                  <Plus className="size-4" />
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
              {filtered.map((supplier) => (
                <Link
                  key={supplier.id}
                  href={`/fornecedores/${encodeURIComponent(supplier.id)}`}
                  className="flex items-start gap-3 p-4 hover:bg-surface-subtle"
                >
                  <span className="rounded-lg bg-primary-soft p-2 text-primary">
                    <Building2 className="size-4" aria-hidden="true" />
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
                  <ChevronRight className="mt-1 size-4 shrink-0 text-muted" aria-hidden="true" />
                </Link>
              ))}
            </div>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[900px] text-left text-sm">
                <thead className="bg-surface-subtle text-xs uppercase tracking-wide text-muted">
                  <tr>
                    <th className="px-5 py-3 font-semibold">Fornecedor</th>
                    <th className="px-5 py-3 font-semibold">Tipo/documento</th>
                    <th className="px-5 py-3 font-semibold">Contato</th>
                    <th className="px-5 py-3 font-semibold">Localidade</th>
                    <th className="px-5 py-3 font-semibold">Status</th>
                    <th className="px-5 py-3 text-right font-semibold">Ação</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {filtered.map((supplier) => (
                    <tr key={supplier.id} className="hover:bg-surface-subtle">
                      <td className="px-5 py-4">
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
                      <td className="px-5 py-4">
                        <p>{supplier.kind === 'COMPANY' ? 'Pessoa jurídica' : 'Pessoa física'}</p>
                        <p className="text-muted">{supplier.document ?? 'Não informado'}</p>
                      </td>
                      <td className="px-5 py-4">
                        <p>{supplier.email ?? 'E-mail não informado'}</p>
                        <p className="text-muted">
                          {supplier.mobile ?? supplier.phone ?? 'Telefone não informado'}
                        </p>
                      </td>
                      <td className="px-5 py-4 text-muted">
                        {[supplier.city, supplier.state].filter(Boolean).join(' / ') ||
                          'Não informada'}
                      </td>
                      <td className="px-5 py-4">
                        <SupplierStatusBadge supplier={supplier} />
                      </td>
                      <td className="px-5 py-4 text-right">
                        <Button variant="ghost" asChild className="min-h-9 px-3">
                          <Link
                            href={`/fornecedores/${encodeURIComponent(supplier.id)}`}
                            aria-label={`Abrir fornecedor ${supplier.name}`}
                          >
                            Detalhes
                            <ChevronRight className="size-4" aria-hidden="true" />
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
