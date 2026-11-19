'use client';

import { IconSearch, IconX } from '@tabler/icons-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { FilterField, FilterSearch, FilterSelect, filterControlClass } from '@/components/reports/filter-controls';
import { PeriodFilter, calendarDate } from '@/components/reports/period-filter';
import { ReportExport } from '@/components/reports/report-export';
import { ReportsNav } from '@/components/reports/reports-nav';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/feedback';
import { Input } from '@/components/ui/fields';
import { Badge, Card, PageHeader } from '@/components/ui/page';
import { formatCurrency, formatNumber } from '@/lib/format';
import { searchByKeywords } from '@/lib/product-search';
import { loadAbcReport, type AbcReport } from '@/lib/screen-data';
import { cn } from '@/lib/styles';
import { useResource } from '@/lib/use-resource';

type AbcClass = AbcReport['rows'][number]['class'];

export default function AbcReportPage(): React.ReactNode {
  const [from, setFrom] = useState(() => calendarDate(-29));
  const [to, setTo] = useState(() => calendarDate());
  const [warehouseId, setWarehouseId] = useState('');
  const [seller, setSeller] = useState('');
  const [category, setCategory] = useState('');
  const [brand, setBrand] = useState('');
  const [channel, setChannel] = useState('');
  const [metric, setMetric] = useState<'value' | 'quantity'>('value');
  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState('');
  const loader = useCallback(
    () =>
      loadAbcReport({
        from,
        to,
        warehouseId: warehouseId || undefined,
        seller: seller || undefined,
        category: category || undefined,
        brand: brand || undefined,
        channel: channel || undefined,
        metric,
      }),
    [from, to, warehouseId, seller, category, brand, channel, metric],
  );
  const cache = useMemo(
    () => ({
      key: `screen:reports:abc:${from}:${to}:${warehouseId}:${seller}:${category}:${brand}:${channel}:${metric}`,
      tags: ['reports'],
    }),
    [from, to, warehouseId, seller, category, brand, channel, metric],
  );
  const { data, error, loading, reload } = useResource(loader, cache);
  const [options, setOptions] = useState<AbcReport['options'] | null>(null);
  useEffect(() => {
    if (data?.options) setOptions(data.options);
  }, [data]);
  const choices = options ?? data?.options;
  const rows = useMemo(
    () =>
      searchByKeywords(
        (data?.rows ?? []).filter((row) => !classFilter || row.class === classFilter),
        search,
        (row) => [row.name, row.sku, row.category, row.brand],
      ),
    [data?.rows, search, classFilter],
  );

  return (
    <div className="space-y-4">
      <PageHeader
        title="Curva ABC"
        description="Produtos mais vendidos no período. A classe vem da API: A até 80%, B até 95% e C o restante."
        actions={
          <ReportExport
            path="abc"
            query={{
              from,
              to,
              warehouseId: warehouseId || undefined,
              seller: seller || undefined,
              category: category || undefined,
              brand: brand || undefined,
              channel: channel || undefined,
              metric,
            }}
          />
        }
      />
      <ReportsNav />
      <Card className="space-y-3 p-3 sm:p-4">
        <PeriodFilter from={from} to={to} onChange={(nextFrom, nextTo) => { setFrom(nextFrom); setTo(nextTo); }} />
        <div className="flex flex-wrap items-end gap-3">
          <FilterField id="abc-metric" label="Classificar por" className="w-full sm:w-44">
            <FilterSelect id="abc-metric" value={metric} onChange={(event) => setMetric(event.target.value as 'value' | 'quantity')}>
              <option value="value">Valor vendido</option>
              <option value="quantity">Quantidade vendida</option>
            </FilterSelect>
          </FilterField>
          <FilterField id="abc-warehouse" label="Depósito" className="w-full sm:w-44">
            <FilterSelect id="abc-warehouse" value={warehouseId} onChange={(event) => setWarehouseId(event.target.value)}>
              <option value="">Todos</option>
              {(choices?.warehouses ?? []).map((warehouse) => (
                <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>
              ))}
            </FilterSelect>
          </FilterField>
          <FilterField id="abc-seller" label="Vendedor" className="w-full sm:w-44">
            <FilterSelect id="abc-seller" value={seller} onChange={(event) => setSeller(event.target.value)}>
              <option value="">Todos</option>
              <option value="none">Sem vendedor</option>
              {(choices?.sellers ?? []).map((person) => (
                <option key={person.id} value={person.id}>{person.name}</option>
              ))}
            </FilterSelect>
          </FilterField>
          <FilterField id="abc-channel" label="Canal" className="w-full sm:w-40">
            <FilterSelect id="abc-channel" value={channel} onChange={(event) => setChannel(event.target.value)}>
              <option value="">Todos</option>
              {(choices?.channels ?? []).map((item) => (
                <option key={item.id} value={item.id}>{item.label}</option>
              ))}
            </FilterSelect>
          </FilterField>
          <OptionSearch
            id="abc-category"
            label="Categoria"
            value={category}
            options={choices?.categories ?? []}
            placeholder="Buscar categoria"
            emptyMessage="Nenhuma categoria com esse nome."
            onChange={setCategory}
          />
          <OptionSearch
            id="abc-brand"
            label="Marca"
            value={brand}
            options={choices?.brands ?? []}
            placeholder="Buscar marca"
            emptyMessage="Nenhuma marca com esse nome."
            onChange={setBrand}
          />
        </div>
      </Card>
      {loading ? <LoadingState label="Carregando a curva ABC" /> : null}
      {error ? <ErrorState message={error} onRetry={reload} /> : null}
      {data ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {data.classes.map((item) => (
              <Card key={item.class} className="p-4">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-xs font-medium uppercase tracking-wide text-muted">Classe {item.class}</p>
                  <ClassBadge name={item.class} />
                </div>
                <p className="mt-1 text-2xl font-semibold tabular-nums">{formatShare(item.share)}</p>
                <p className="mt-1 text-sm text-muted">
                  {formatNumber(item.products)} {item.products === 1 ? 'produto' : 'produtos'} · {formatCurrency(item.total)} · {formatNumber(item.quantity)} un
                </p>
              </Card>
            ))}
          </div>
          <Card className="overflow-hidden">
            <header className="flex flex-col gap-3 border-b border-border px-4 py-3 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h2 className="font-semibold">Produtos</h2>
                <p className="mt-0.5 text-xs text-muted">
                  {data.metric === 'quantity'
                    ? 'A ordem e a classe seguem a quantidade.'
                    : 'A ordem e a classe seguem o valor.'}{' '}
                  {formatNumber(data.productCount)} no filtro · {formatCurrency(data.total)} · {formatNumber(data.quantity)} un.
                </p>
              </div>
              <div className="flex flex-wrap items-end gap-3">
                <FilterField id="abc-class" label="Classe na lista" className="w-full sm:w-36">
                  <FilterSelect id="abc-class" value={classFilter} onChange={(event) => setClassFilter(event.target.value)}>
                    <option value="">Todas</option>
                    <option value="A">A</option>
                    <option value="B">B</option>
                    <option value="C">C</option>
                  </FilterSelect>
                </FilterField>
                <FilterField id="abc-search" label="Produto" className="w-full sm:w-64">
                  <FilterSearch
                    id="abc-search"
                    value={search}
                    placeholder="Nome, SKU, categoria ou marca"
                    onChange={(event) => setSearch(event.target.value)}
                  />
                </FilterField>
              </div>
            </header>
            {rows.length === 0 ? (
              <EmptyState
                title={search || classFilter ? 'Nenhum produto nessa leitura' : 'Nenhuma venda no período'}
                message={
                  search || classFilter
                    ? 'A busca e a classe só escondem linhas. A curva continua a do filtro de cima.'
                    : 'Entram produtos de vendas confirmadas. Rascunho e cancelamento ficam de fora.'
                }
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-left text-sm">
                  <thead className="bg-surface-subtle text-xs font-medium uppercase tracking-wide text-muted">
                    <tr>
                      <th className="px-3 py-2">Classe</th>
                      <th className="px-3 py-2">Produto</th>
                      <th className="px-3 py-2 text-right">Quantidade</th>
                      <th className="px-3 py-2 text-right">Valor</th>
                      <th className="px-3 py-2 text-right">Parte</th>
                      <th className="px-3 py-2 text-right">Acumulado</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {rows.map((row) => (
                      <tr key={row.productId} className="hover:bg-surface-subtle">
                        <td className="px-3 py-2"><ClassBadge name={row.class} /></td>
                        <td className="px-3 py-2">
                          <p className="font-medium">{row.name}</p>
                          <p className="text-xs text-muted">{row.sku} · {row.category} · {row.brand}</p>
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatNumber(row.quantity)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatCurrency(row.total)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatShare(row.share)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatShare(row.cumulative)}</td>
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

function ClassBadge({ name }: { name: AbcClass }): React.ReactNode {
  const tone = name === 'A' ? 'success' : name === 'B' ? 'warning' : 'neutral';
  return <Badge tone={tone}>{name}</Badge>;
}

function formatShare(value: number): string {
  return `${new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value)}%`;
}

function OptionSearch({
  id,
  label,
  value,
  options,
  placeholder,
  emptyMessage,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  options: string[];
  placeholder: string;
  emptyMessage: string;
  onChange: (next: string) => void;
}): React.ReactNode {
  const rootRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const needle = query.trim().toLocaleLowerCase('pt-BR');
  const found = needle
    ? options.filter((item) => item.toLocaleLowerCase('pt-BR').includes(needle))
    : [];
  const matches = found.slice(0, 8);

  useEffect(() => {
    if (!open) return;
    function close(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  function choose(next: string) {
    onChange(next);
    setQuery('');
    setOpen(false);
  }

  return (
    <FilterField id={id} label={label} className="w-full sm:w-52">
      <div ref={rootRef} className="relative">
        <IconSearch className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" aria-hidden="true" />
        <Input
          id={id}
          role="combobox"
          aria-expanded={open}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          value={open ? query : value}
          placeholder={placeholder}
          className={cn(filterControlClass, 'pl-9', value && 'pr-8')}
          onFocus={() => {
            setQuery(value);
            setActive(0);
            setOpen(true);
          }}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
            setOpen(true);
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault();
              if (!matches.length) return;
              const offset = event.key === 'ArrowDown' ? 1 : -1;
              setActive((current) => (current + offset + matches.length) % matches.length);
            }
            if (event.key === 'Enter') {
              event.preventDefault();
              if (!needle) choose('');
              else if (matches[active]) choose(matches[active]);
            }
            if (event.key === 'Escape') {
              setQuery('');
              setOpen(false);
            }
          }}
        />
        {value ? (
          <button
            type="button"
            className="absolute top-1/2 right-1.5 grid size-6 -translate-y-1/2 place-items-center rounded-full text-muted hover:bg-surface hover:text-foreground"
            aria-label={`Limpar ${label.toLocaleLowerCase('pt-BR')}`}
            onMouseDown={(event) => {
              event.preventDefault();
              choose('');
            }}
          >
            <IconX className="size-3.5" aria-hidden="true" />
          </button>
        ) : null}
        {open ? (
          <ul
            id={`${id}-list`}
            role="listbox"
            className="absolute z-20 mt-1.5 max-h-56 w-full overflow-y-auto rounded-xl border border-border bg-surface p-1 shadow-card"
          >
            {!needle ? (
              <li className="px-3 py-2 text-sm text-muted">Digite para buscar.</li>
            ) : matches.length === 0 ? (
              <li className="px-3 py-2 text-sm text-muted">{emptyMessage}</li>
            ) : (
              matches.map((item, index) => (
                <li key={item}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={item === value}
                    className={cn(
                      'w-full rounded-lg px-2.5 py-1.5 text-left text-sm hover:bg-surface-subtle',
                      (index === active || item === value) && 'bg-primary-soft font-medium text-foreground',
                    )}
                    onMouseEnter={() => setActive(index)}
                    onMouseDown={(event) => {
                      event.preventDefault();
                      choose(item);
                    }}
                  >
                    {item}
                  </button>
                </li>
              ))
            )}
            {found.length > matches.length ? (
              <li className="px-3 py-2 text-xs text-muted">Continue digitando para reduzir a lista.</li>
            ) : null}
          </ul>
        ) : null}
      </div>
    </FilterField>
  );
}
