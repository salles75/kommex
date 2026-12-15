'use client';

import { IconChevronLeft, IconFilter, IconX } from '@tabler/icons-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';

import {
  activeFilterCount,
  columnChoices,
  foldFilterText,
  toggleColumnValue,
  type ColumnDef,
} from '@/lib/column-filter';
import { cn } from '@/lib/styles';

import { Button } from './button';
import { Input } from './fields';

export function ColumnFilter<T>({
  rows,
  columns,
  selected,
  onChange,
}: {
  rows: T[];
  columns: Array<ColumnDef<T>>;
  selected: Record<string, string[]>;
  onChange: (next: Record<string, string[]>) => void;
}): React.ReactNode {
  const [open, setOpen] = useState(false);
  const [columnId, setColumnId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const column = columns.find((item) => item.id === columnId) ?? null;
  const count = activeFilterCount(selected);

  useEffect(() => {
    if (!open) return;
    searchRef.current?.focus();
    function onPointer(event: PointerEvent): void {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent): void {
      if (event.key !== 'Escape') return;
      if (columnId) {
        setColumnId(null);
        setQuery('');
        return;
      }
      setOpen(false);
    }
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [columnId, open]);

  const folded = foldFilterText(query.trim());
  const columnList = useMemo(
    () => columns.filter((item) => !folded || foldFilterText(item.label).includes(folded)),
    [columns, folded],
  );
  const valueList = useMemo(() => {
    if (!column) return [];
    return columnChoices(rows, column).filter(
      (choice) => !folded || foldFilterText(choice.label).includes(folded),
    );
  }, [column, folded, rows]);

  const chips = columns.flatMap((item) => {
    const values = selected[item.id] ?? [];
    if (!values.length) return [];
    const labels = new Map(columnChoices(rows, item).map((choice) => [choice.value, choice.label]));
    return values.map((value) => ({
      columnId: item.id,
      columnLabel: item.label,
      value,
      label: labels.get(value) ?? (item.labelOf?.(value) || 'Não informado'),
    }));
  });

  function openColumn(id: string): void {
    setColumnId(id);
    setQuery('');
  }

  return (
    <>
      <div ref={rootRef} className="relative shrink-0">
        <Button
          type="button"
          variant="secondary"
          aria-expanded={open}
          aria-controls={listId}
          className={cn('min-h-11 px-4', (open || count > 0) && 'border-primary bg-primary-soft text-primary')}
          onClick={() => {
            setOpen((current) => !current);
            setColumnId(null);
            setQuery('');
          }}
        >
          <IconFilter className="size-4" />
          Filtrar
          {count > 0 ? (
            <span className="rounded-full bg-primary px-1.5 text-xs text-on-primary">{count}</span>
          ) : null}
        </Button>
        {open ? (
          <div className="absolute right-0 top-full z-30 mt-1 w-72 max-w-[calc(100vw-2rem)] rounded-xl border border-border bg-surface p-2 shadow-card">
            {column ? (
              <button
                type="button"
                className="mb-1 flex w-full items-center gap-1 rounded-lg px-2 py-1.5 text-left text-sm font-medium hover:bg-surface-subtle"
                onClick={() => {
                  setColumnId(null);
                  setQuery('');
                }}
              >
                <IconChevronLeft className="size-4 text-muted" />
                {column.label}
              </button>
            ) : null}
            <Input
              ref={searchRef}
              type="search"
              aria-label="Busca"
              placeholder="Busca"
              value={query}
              className="min-h-9 rounded-lg"
              onChange={(event) => setQuery(event.target.value)}
            />
            <div id={listId} role="listbox" aria-label={column?.label ?? 'Colunas'} className="mt-1 max-h-64 overflow-auto">
              {column
                ? valueList.map((choice) => {
                    const checked = (selected[column.id] ?? []).includes(choice.value);
                    return (
                      <label
                        key={choice.value || '__blank'}
                        className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-surface-subtle"
                      >
                        <input
                          type="checkbox"
                          className="size-4 accent-primary"
                          checked={checked}
                          onChange={() => onChange(toggleColumnValue(selected, column.id, choice.value))}
                        />
                        <span className="truncate" title={choice.label}>
                          {choice.label}
                        </span>
                      </label>
                    );
                  })
                : columnList.map((item) => {
                    const picked = selected[item.id]?.length ?? 0;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="option"
                        className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-2 text-left text-sm hover:bg-surface-subtle"
                        onClick={() => openColumn(item.id)}
                      >
                        <span className="truncate">{item.label}</span>
                        {picked > 0 ? <span className="text-xs text-primary">{picked}</span> : null}
                      </button>
                    );
                  })}
              {column && valueList.length === 0 ? (
                <p className="px-2 py-3 text-sm text-muted">Nenhum valor nesta coluna.</p>
              ) : null}
              {!column && columnList.length === 0 ? (
                <p className="px-2 py-3 text-sm text-muted">Nenhuma coluna encontrada.</p>
              ) : null}
            </div>
            {count > 0 ? (
              <button
                type="button"
                className="mt-1 w-full rounded-lg px-2 py-1.5 text-left text-sm text-primary hover:bg-surface-subtle"
                onClick={() => onChange({})}
              >
                Limpar filtros
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
      {chips.length ? (
        <div className="flex basis-full flex-wrap gap-1.5">
          {chips.map((chip) => (
            <button
              key={`${chip.columnId}:${chip.value}`}
              type="button"
              className="inline-flex max-w-full items-center gap-1 rounded-full border border-border bg-surface-subtle px-2.5 py-1 text-xs text-foreground"
              onClick={() => onChange(toggleColumnValue(selected, chip.columnId, chip.value))}
            >
              <span className="truncate">
                {chip.columnLabel}: {chip.label}
              </span>
              <IconX className="size-3.5 shrink-0 text-muted" />
            </button>
          ))}
        </div>
      ) : null}
    </>
  );
}
