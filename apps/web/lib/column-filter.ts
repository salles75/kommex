export interface ColumnDef<T> {
  id: string;
  label: string;
  value: (row: T) => string;
  labelOf?: (value: string) => string;
  choices?: Array<{ value: string; label: string }>;
}

export function foldFilterText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLocaleLowerCase('pt-BR');
}

export function calendarDay(value: string | null | undefined): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

export function columnChoices<T>(
  rows: T[],
  column: ColumnDef<T>,
): Array<{ value: string; label: string }> {
  const labelOf = column.labelOf ?? ((value: string) => value || 'Não informado');
  const seen = new Map<string, string>();
  for (const choice of column.choices ?? []) {
    if (!seen.has(choice.value)) seen.set(choice.value, choice.label || 'Não informado');
  }
  for (const row of rows) {
    const value = column.value(row);
    if (!seen.has(value)) seen.set(value, labelOf(value) || 'Não informado');
  }
  return [...seen.entries()]
    .map(([value, label]) => ({ value, label }))
    .sort((left, right) => left.label.localeCompare(right.label, 'pt-BR', { numeric: true }));
}

export function rowMatchesColumns<T>(
  row: T,
  columns: Array<ColumnDef<T>>,
  selected: Record<string, string[]>,
): boolean {
  for (const column of columns) {
    const picked = selected[column.id];
    if (!picked?.length) continue;
    if (!picked.includes(column.value(row))) return false;
  }
  return true;
}

export function toggleColumnValue(
  selected: Record<string, string[]>,
  columnId: string,
  value: string,
): Record<string, string[]> {
  const current = selected[columnId] ?? [];
  const nextValues = current.includes(value)
    ? current.filter((item) => item !== value)
    : [...current, value];
  const next = { ...selected };
  if (nextValues.length) next[columnId] = nextValues;
  else delete next[columnId];
  return next;
}

export function activeFilterCount(selected: Record<string, string[]>): number {
  return Object.values(selected).reduce((sum, values) => sum + values.length, 0);
}
