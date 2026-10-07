import { IconTrash } from '@tabler/icons-react';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/styles';

export function LineEditor({
  columns,
  filter,
  note,
  onRemove,
  removeLabel,
  removeDisabled,
  children,
}: {
  columns: string;
  filter?: React.ReactNode;
  note?: React.ReactNode;
  onRemove: () => void;
  removeLabel: string;
  removeDisabled?: boolean;
  children: React.ReactNode;
}): React.ReactNode {
  return (
    <div className="border-t p-5 first:border-t-0 sm:px-6">
      <div className={cn('grid items-end gap-x-3 gap-y-4', columns)}>
        {filter ? <div className="col-span-full">{filter}</div> : null}
        {children}
        <Button
          type="button"
          variant="ghost"
          className="size-11 justify-self-end px-0 text-danger"
          aria-label={removeLabel}
          disabled={removeDisabled}
          onClick={onRemove}
        >
          <IconTrash className="size-4" />
        </Button>
      </div>
      {note ? <div className="mt-3 text-xs leading-relaxed text-muted">{note}</div> : null}
    </div>
  );
}

export function LineValue({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}): React.ReactNode {
  return (
    <div>
      <p className="mb-1.5 text-sm font-medium">{label}</p>
      <p className="flex min-h-11 items-center text-sm font-semibold tabular-nums">{children}</p>
    </div>
  );
}
