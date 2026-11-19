'use client';

import { IconCalendar, IconChevronLeft, IconChevronRight } from '@tabler/icons-react';
import { useEffect, useId, useRef, useState } from 'react';

import { DateInput } from '@/components/ui/date-input';
import { cn } from '@/lib/styles';

export function calendarDate(offset = 0): string {
  const date = new Date();
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() + offset);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

const dateClass =
  'h-8 w-[6.6rem] min-h-0 rounded-none border-0 bg-transparent px-0 py-0 text-sm font-medium tabular-nums shadow-none hover:border-transparent focus:border-transparent focus:bg-transparent focus:ring-0';

export function PeriodFilter({
  from,
  to,
  onChange,
}: {
  from: string;
  to: string;
  onChange: (from: string, to: string) => void;
}): React.ReactNode {
  const today = calendarDate();
  const presets = [
    { id: 'today', label: 'Hoje', from: today, to: today },
    { id: 'yesterday', label: 'Ontem', from: calendarDate(-1), to: calendarDate(-1) },
    { id: 'week', label: '7 dias', from: calendarDate(-6), to: today },
    { id: 'month', label: '30 dias', from: calendarDate(-29), to: today },
  ];

  function apply(nextFrom: string, nextTo: string) {
    if (!nextFrom || !nextTo) return;
    onChange(nextFrom <= nextTo ? nextFrom : nextTo, nextFrom <= nextTo ? nextTo : nextFrom);
  }

  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div
        role="group"
        aria-label="Atalhos de período"
        className="inline-flex max-w-full flex-wrap gap-0.5 self-start rounded-2xl bg-surface-subtle p-1"
      >
        {presets.map((preset) => {
          const active = from === preset.from && to === preset.to;
          return (
            <button
              key={preset.id}
              type="button"
              aria-pressed={active}
              className={cn(
                'h-8 rounded-xl px-3 text-sm font-medium',
                active
                  ? 'bg-surface text-foreground shadow-[0_1px_2px_rgb(26_42_50/0.08)]'
                  : 'text-muted hover:bg-surface/70 hover:text-foreground',
              )}
              onClick={() => onChange(preset.from, preset.to)}
            >
              {preset.label}
            </button>
          );
        })}
      </div>
      <div className="inline-flex max-w-full items-center self-end overflow-visible rounded-2xl border border-border bg-surface p-1 shadow-[0_1px_2px_rgb(26_42_50/0.04)] sm:self-auto">
        <DateChip id="report-from" label="De" align="start" value={from} onChange={(nextFrom) => apply(nextFrom, to)} />
        <span className="mx-0.5 h-5 w-px bg-border" aria-hidden="true" />
        <DateChip id="report-to" label="Até" align="end" value={to} onChange={(nextTo) => apply(from, nextTo)} />
      </div>
    </div>
  );
}

function DateChip({
  id,
  label,
  align,
  value,
  onChange,
}: {
  id: string;
  label: string;
  align: 'start' | 'end';
  value: string;
  onChange: (iso: string) => void;
}): React.ReactNode {
  const rootRef = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    function close(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <div className="flex h-8 items-center gap-1 rounded-xl px-2.5">
        <label htmlFor={id} className="text-[11px] font-semibold tracking-[0.12em] text-muted uppercase">
          {label}
        </label>
        <DateInput id={id} value={value} className={dateClass} onChange={onChange} onActivate={() => setOpen(true)} />
        <button
          type="button"
          className={cn(
            'grid size-6 shrink-0 place-items-center rounded-lg text-muted hover:bg-surface-subtle hover:text-foreground',
            open && 'bg-primary-soft text-primary',
          )}
          aria-label={`Abrir calendário de ${label}`}
          aria-expanded={open}
          aria-controls={panelId}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => setOpen((current) => !current)}
        >
          <IconCalendar className="size-4" aria-hidden="true" />
        </button>
      </div>
      {open ? (
        <DateCalendar
          id={panelId}
          label={label}
          align={align}
          value={value}
          onSelect={(next) => {
            onChange(next);
            setOpen(false);
          }}
        />
      ) : null}
    </div>
  );
}

const weekdays = ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'];

function DateCalendar({
  id,
  label,
  align,
  value,
  onSelect,
}: {
  id: string;
  label: string;
  align: 'start' | 'end';
  value: string;
  onSelect: (iso: string) => void;
}): React.ReactNode {
  const selected = parseIso(value);
  const [cursor, setCursor] = useState(() => {
    const base = selected ?? new Date();
    return { year: base.getFullYear(), month: base.getMonth() };
  });

  useEffect(() => {
    const next = parseIso(value);
    if (!next) return;
    setCursor({ year: next.getFullYear(), month: next.getMonth() });
  }, [value]);
  const formatted = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' }).format(
    new Date(cursor.year, cursor.month, 1, 12),
  );
  const title = formatted.charAt(0).toLocaleUpperCase('pt-BR') + formatted.slice(1);
  const days = monthDays(cursor.year, cursor.month);
  const today = calendarDate();

  return (
    <div
      id={id}
      role="dialog"
      aria-label={`Calendário de ${label}`}
      className={cn(
        'absolute top-[calc(100%+0.55rem)] z-30 w-[17.5rem] rounded-2xl border border-border bg-surface p-3 shadow-card',
        align === 'end' ? 'right-0' : 'left-0',
      )}
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <CalendarStep label="Mês anterior" onClick={() => shiftMonth(setCursor, -1)}>
          <IconChevronLeft className="size-4" aria-hidden="true" />
        </CalendarStep>
        <p className="text-sm font-semibold">{title}</p>
        <CalendarStep label="Próximo mês" onClick={() => shiftMonth(setCursor, 1)}>
          <IconChevronRight className="size-4" aria-hidden="true" />
        </CalendarStep>
      </div>
      <div className="grid grid-cols-7 gap-0.5 text-center">
        {weekdays.map((day) => (
          <span key={day} className="py-1 text-[10px] font-semibold tracking-wide text-muted uppercase">
            {day}
          </span>
        ))}
        {days.map((day) => {
          const active = day.iso === value;
          return (
            <button
              key={day.iso}
              type="button"
              className={cn(
                'h-8 rounded-lg text-sm tabular-nums hover:bg-surface-subtle',
                day.outside && 'text-muted/45',
                day.iso === today && !active && 'bg-primary-soft font-semibold text-primary',
                active && 'bg-primary font-semibold text-on-primary hover:bg-primary',
              )}
              aria-pressed={active}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => onSelect(day.iso)}
            >
              {day.day}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function CalendarStep({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}): React.ReactNode {
  return (
    <button
      type="button"
      className="grid size-7 place-items-center rounded-lg text-muted hover:bg-surface-subtle hover:text-foreground"
      aria-label={label}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function shiftMonth(
  setCursor: React.Dispatch<React.SetStateAction<{ year: number; month: number }>>,
  delta: number,
): void {
  setCursor((current) => {
    const next = new Date(current.year, current.month + delta, 1, 12);
    return { year: next.getFullYear(), month: next.getMonth() };
  });
}

function monthDays(year: number, month: number): Array<{ iso: string; day: number; outside: boolean }> {
  const first = new Date(year, month, 1, 12);
  const start = new Date(year, month, 1 - ((first.getDay() + 6) % 7), 12);
  const days = Array.from({ length: 42 }, (_, index) => {
    const date = new Date(start);
    date.setDate(start.getDate() + index);
    return {
      iso: calendarDateFrom(date),
      day: date.getDate(),
      outside: date.getMonth() !== month,
    };
  });
  const lastRow = days.slice(35);
  return lastRow.every((day) => day.outside) ? days.slice(0, 35) : days;
}

function parseIso(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12);
  return Number.isNaN(date.getTime()) ? null : date;
}

function calendarDateFrom(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}
