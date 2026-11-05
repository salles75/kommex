'use client';

const COLORS = ['#0f766e', '#d97706', '#0284c7', '#e11d48', '#7c3aed', '#65a30d', '#64748b'];

export function groupChartSlices(
  rows: Array<{ label: string; value: number }>,
  limit = 6,
): Array<{ label: string; value: number }> {
  const sorted = rows.filter((row) => row.value > 0).sort((a, b) => b.value - a.value);
  if (sorted.length <= limit) return sorted;
  const rest = sorted.slice(limit).reduce((sum, row) => sum + row.value, 0);
  return [...sorted.slice(0, limit), { label: 'Outras', value: rest }];
}

export function BarChart({
  rows,
  formatValue,
  empty,
}: {
  rows: Array<{ label: string; value: number }>;
  formatValue: (value: number) => string;
  empty: string;
}): React.ReactNode {
  if (rows.length === 0) return <p className="text-sm text-muted">{empty}</p>;
  const max = Math.max(...rows.map((row) => row.value), 1);
  return (
    <ul className="space-y-3">
      {rows.map((row) => (
        <li key={row.label}>
          <div className="flex items-baseline justify-between gap-3 text-xs">
            <span className="truncate">{row.label}</span>
            <span className="shrink-0 tabular-nums text-muted">{formatValue(row.value)}</span>
          </div>
          <div className="mt-1 h-2 rounded-full bg-surface-subtle">
            <div
              className="h-2 rounded-full bg-primary"
              style={{ width: `${Math.max((row.value / max) * 100, row.value > 0 ? 2 : 0)}%` }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

export function ColumnChart({
  rows,
  formatValue,
  empty,
  activeLabel,
  onSelect,
}: {
  rows: Array<{ label: string; value: number; id?: string }>;
  formatValue: (value: number) => string;
  empty: string;
  activeLabel?: string;
  onSelect?: (id: string) => void;
}): React.ReactNode {
  if (rows.length === 0) return <p className="text-sm text-muted">{empty}</p>;
  const max = Math.max(...rows.map((row) => row.value), 1);
  return (
    <ul className="grid grid-cols-2 gap-2 min-[520px]:grid-cols-4 xl:grid-cols-7">
      {rows.map((row) => {
        const active = row.label === activeLabel;
        const height = row.value <= 0 ? 0 : Math.max((row.value / max) * 100, 8);
        return (
          <li key={row.id ?? row.label}>
            <button
              type="button"
              className={`w-full rounded-lg border px-2 py-2 text-left ${active ? 'border-primary bg-primary-soft' : 'border-border hover:border-primary/40'}`}
              onClick={() => (row.id && onSelect ? onSelect(row.id) : undefined)}
            >
              <p className={`text-xs ${active ? 'font-semibold' : 'text-muted'}`}>{row.label}</p>
              <div className="mt-2 flex h-16 items-end rounded-md bg-surface-subtle">
                <div
                  className={`w-full rounded-md ${active ? 'bg-primary' : 'bg-primary/55'}`}
                  style={{ height: `${height}%` }}
                  title={formatValue(row.value)}
                />
              </div>
              <p className={`mt-2 text-xs tabular-nums ${active ? 'font-semibold' : ''}`}>{formatValue(row.value)}</p>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export function PieChart({
  rows,
  formatValue,
  empty,
}: {
  rows: Array<{ label: string; value: number }>;
  formatValue: (value: number) => string;
  empty: string;
}): React.ReactNode {
  const slices = groupChartSlices(rows);
  const total = slices.reduce((sum, slice) => sum + slice.value, 0);
  if (total <= 0) return <p className="text-sm text-muted">{empty}</p>;
  const paths = slices.map((slice, index) => {
    const sweep = (slice.value / total) * Math.PI * 2;
    const start =
      -Math.PI / 2 +
      slices.slice(0, index).reduce((sum, item) => sum + (item.value / total) * Math.PI * 2, 0);
    const end = start + sweep;
    if (slices.length === 1) {
      return <circle key={slice.label} cx="50" cy="50" r="40" fill={COLORS[index % COLORS.length]} />;
    }
    const large = sweep > Math.PI ? 1 : 0;
    const x1 = 50 + 40 * Math.cos(start);
    const y1 = 50 + 40 * Math.sin(start);
    const x2 = 50 + 40 * Math.cos(end);
    const y2 = 50 + 40 * Math.sin(end);
    return (
      <path
        key={slice.label}
        d={`M 50 50 L ${x1} ${y1} A 40 40 0 ${large} 1 ${x2} ${y2} Z`}
        fill={COLORS[index % COLORS.length]}
      />
    );
  });

  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
      <svg viewBox="0 0 100 100" className="mx-auto size-36 shrink-0" role="img" aria-label="Gráfico de pizza">
        {paths}
      </svg>
      <ul className="min-w-0 flex-1 space-y-2 text-sm">
        {slices.map((slice, index) => (
          <li key={slice.label} className="flex items-center justify-between gap-3">
            <span className="flex min-w-0 items-center gap-2">
              <span
                className="size-2.5 shrink-0 rounded-full"
                style={{ backgroundColor: COLORS[index % COLORS.length] }}
              />
              <span className="truncate">{slice.label}</span>
            </span>
            <span className="shrink-0 tabular-nums text-muted">
              {((slice.value / total) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}% ·{' '}
              {formatValue(slice.value)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
