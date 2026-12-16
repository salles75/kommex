import { describe, expect, it } from 'vitest';

import {
  calendarDay,
  columnChoices,
  rowMatchesColumns,
  toggleColumnValue,
  type ColumnDef,
} from './column-filter';

interface Row {
  name: string;
  status: string;
  createdAt: string | null;
}

const columns: Array<ColumnDef<Row>> = [
  { id: 'name', label: 'Nome', value: (row) => row.name },
  {
    id: 'status',
    label: 'Status',
    value: (row) => row.status,
    labelOf: (value) => (value === 'ACTIVE' ? 'Ativo' : 'Inativo'),
  },
  {
    id: 'created',
    label: 'Dt. criação',
    value: (row) => calendarDay(row.createdAt),
    labelOf: (value) => value || 'Não informada',
  },
];

const rows: Row[] = [
  { name: 'Arroz', status: 'ACTIVE', createdAt: '2026-12-15T13:00:00.000Z' },
  { name: 'Feijão', status: 'INACTIVE', createdAt: null },
];

describe('column filter', () => {
  it('keeps a fixed choice even when no row has that value', () => {
    const status = columns[1]!;
    const onlyActive = rows.filter((row) => row.status === 'ACTIVE');
    expect(
      columnChoices(onlyActive, { ...status, choices: [{ value: 'INACTIVE', label: 'Inativo' }] }).map(
        (choice) => choice.label,
      ),
    ).toEqual(['Ativo', 'Inativo']);
  });

  it('lists each column value once, with the display label', () => {
    expect(columnChoices(rows, columns[1]!).map((choice) => choice.label)).toEqual(['Ativo', 'Inativo']);
    expect(columnChoices(rows, columns[2]!).some((choice) => choice.label === 'Não informada')).toBe(true);
  });

  it('keeps a row when the column has no selection and drops it when the value is excluded', () => {
    expect(rowMatchesColumns(rows[0]!, columns, {})).toBe(true);
    const selected = toggleColumnValue({}, 'status', 'INACTIVE');
    expect(rowMatchesColumns(rows[0]!, columns, selected)).toBe(false);
    expect(rowMatchesColumns(rows[1]!, columns, selected)).toBe(true);
    expect(toggleColumnValue(selected, 'status', 'INACTIVE')).toEqual({});
  });

  it('groups a timestamp by the local calendar day', () => {
    const day = calendarDay('2026-12-15T03:30:00.000Z');
    expect(day === '2026-12-15' || day === '2026-12-14').toBe(true);
    expect(calendarDay(null)).toBe('');
  });
});
