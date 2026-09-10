import { Search } from 'lucide-react';
import type { ReactNode } from 'react';

import { Input, Select } from './fields';
import { Card } from './page';

export interface ListToolbarFilter {
  id: string;
  value: string;
  onChange: (value: string) => void;
  options: Array<{ value: string; label: string }>;
  className?: string;
}

export interface ListToolbarProps {
  searchId: string;
  searchPlaceholder: string;
  searchValue: string;
  onSearchChange: (value: string) => void;
  filters?: ListToolbarFilter[];
  count: ReactNode;
}

export function ListToolbar({
  searchId,
  searchPlaceholder,
  searchValue,
  onSearchChange,
  filters = [],
  count,
}: ListToolbarProps): ReactNode {
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-2 p-2 sm:p-2.5 md:flex-nowrap">
        <div className="relative min-w-0 flex-1 min-w-[12rem] max-w-sm">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <Input
            id={searchId}
            type="search"
            className="pl-9"
            placeholder={searchPlaceholder}
            value={searchValue}
            onChange={(e) => onSearchChange(e.target.value)}
          />
        </div>
        {filters.map((filter) => (
          <Select
            key={filter.id}
            id={filter.id}
            value={filter.value}
            onChange={(e) => filter.onChange(e.target.value)}
            className={filter.className ?? 'w-36 shrink-0'}
          >
            {filter.options.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </Select>
        ))}
        <div className="shrink-0 text-sm text-muted md:ml-auto">{count}</div>
      </div>
    </Card>
  );
}
