import { IconChevronDown, IconSearch } from '@tabler/icons-react';
import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react';

import { Input, Select } from '@/components/ui/fields';
import { cn } from '@/lib/styles';

export const filterControlClass =
  'h-9 min-h-9 rounded-xl border-border bg-surface-subtle px-3 py-0 text-sm shadow-none hover:border-primary/30 hover:bg-surface focus:bg-surface';

export function FilterField({
  id,
  label,
  className,
  children,
}: {
  id: string;
  label: string;
  className?: string;
  children: ReactNode;
}): ReactNode {
  return (
    <div className={cn('min-w-0', className)}>
      <label htmlFor={id} className="mb-1 block text-xs font-medium text-muted">
        {label}
      </label>
      {children}
    </div>
  );
}

export function FilterSelect({
  className,
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement>): ReactNode {
  return (
    <div className="relative">
      <Select
        className={cn(filterControlClass, 'cursor-pointer appearance-none pr-8', className)}
        {...props}
      >
        {children}
      </Select>
      <IconChevronDown className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-muted" aria-hidden="true" />
    </div>
  );
}

export function FilterSearch({ className, ...props }: InputHTMLAttributes<HTMLInputElement>): ReactNode {
  return (
    <div className="relative">
      <IconSearch className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" aria-hidden="true" />
      <Input className={cn(filterControlClass, 'pl-9', className)} {...props} />
    </div>
  );
}
