import { IconChevronRight, IconSearch } from '@tabler/icons-react';
import Link from 'next/link';

import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/feedback';
import { Input, Select } from '@/components/ui/fields';
import { listCompanies, readCompanyFilters, type CompanyRow } from '@/lib/platform/companies';
import { PLAN_NAMES, PLAN_TIERS } from '@/lib/plans/pricing';

import { PageHeader, PlanBadge, SectionError, StatusBadge, errorMessage } from '../parts';
import { NewCompany } from './new-company';

export default async function CompaniesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string; plano?: string; nova?: string }>;
}) {
  const params = await searchParams;
  const filters = readCompanyFilters(params);
  let companies: CompanyRow[] = [];
  let failure: string | null = null;
  try {
    companies = await listCompanies(filters);
  } catch (error) {
    console.error('[admin] empresas', error);
    failure = errorMessage(error, 'Não foi possível ler as empresas.');
  }
  const filtered = Boolean(filters.search) || filters.status !== 'all' || filters.plan !== 'all';

  return (
    <>
      <PageHeader
        title="Empresas"
        description="Cada empresa entra no Kommex instalado com o e-mail e a senha do proprietário."
        actions={<NewCompany initiallyOpen={params.nova === '1'} />}
      />

      <form
        action="/admin/empresas"
        className="mb-6 grid gap-3 rounded-3xl border border-border bg-surface p-3 sm:grid-cols-[minmax(0,1fr)_11rem_11rem_auto]"
        role="search"
      >
        <label className="relative">
          <span className="sr-only">Buscar</span>
          <IconSearch className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted" aria-hidden="true" />
          <Input name="q" defaultValue={filters.search} placeholder="Nome, código ou e-mail do proprietário" className="pl-10" />
        </label>
        <label>
          <span className="sr-only">Status</span>
          <Select name="status" defaultValue={filters.status}>
            <option value="all">Todos os status</option>
            <option value="active">Ativas</option>
            <option value="inactive">Inativas</option>
          </Select>
        </label>
        <label>
          <span className="sr-only">Plano</span>
          <Select name="plano" defaultValue={filters.plan}>
            <option value="all">Todos os planos</option>
            {PLAN_TIERS.map((tier) => (
              <option key={tier} value={tier}>
                {PLAN_NAMES[tier]}
              </option>
            ))}
            <option value="none">Sem plano</option>
          </Select>
        </label>
        <div className="flex gap-2">
          <Button type="submit" variant="secondary" className="flex-1 sm:flex-none">
            Filtrar
          </Button>
          {filtered ? (
            <Button asChild variant="ghost">
              <Link href="/admin/empresas">Limpar</Link>
            </Button>
          ) : null}
        </div>
      </form>

      {failure ? <SectionError message={failure} /> : null}

      {!failure ? (
        <section className="overflow-hidden rounded-3xl border border-border bg-surface">
          <div className="flex items-center justify-between border-b border-border px-5 py-3 text-sm text-muted">
            <span aria-live="polite">
              {companies.length} {companies.length === 1 ? 'empresa' : 'empresas'}
            </span>
          </div>
          {companies.length === 0 ? (
            <EmptyState
              title={filtered ? 'Nenhuma empresa com esse filtro' : 'Nenhuma empresa ainda'}
              message={
                filtered
                  ? 'Troque a busca ou os filtros para ver outras empresas.'
                  : 'Crie a primeira empresa para liberar o acesso ao Kommex instalado.'
              }
            />
          ) : (
            <ul className="divide-y divide-border">
              {companies.map((company) => (
                <li key={company.id}>
                  <Link
                    href={`/admin/empresas/${company.id}`}
                    className="grid gap-3 px-5 py-4 transition-colors hover:bg-surface-subtle md:grid-cols-[minmax(0,1.3fr)_minmax(0,1.2fr)_8rem_7rem_1.5rem] md:items-center"
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">{company.name}</span>
                      <span className="block truncate text-xs text-muted">
                        {company.slug}
                        {company.city ? ` · ${company.city}${company.state ? `/${company.state}` : ''}` : ''}
                      </span>
                    </span>
                    <span className="min-w-0 text-sm">
                      <span className="block truncate">{company.owner_email ?? 'Sem proprietário'}</span>
                      <span className="block text-xs text-muted">
                        {company.accounts} {company.accounts === 1 ? 'conta' : 'contas'}
                      </span>
                    </span>
                    <span>
                      <PlanBadge tier={company.plan_tier} />
                    </span>
                    <span>
                      <StatusBadge active={company.active} />
                    </span>
                    <IconChevronRight className="hidden size-5 text-muted md:block" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}
    </>
  );
}
