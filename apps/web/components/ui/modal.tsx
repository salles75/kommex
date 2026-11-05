'use client';

import { IconX } from '@tabler/icons-react';
import { useEffect, useRef } from 'react';

export function Modal({
  open,
  title,
  description,
  onClose,
  children,
  footer,
  wide = false,
}: {
  open: boolean;
  title: React.ReactNode;
  description?: string;
  onClose: () => void;
  children?: React.ReactNode;
  footer?: React.ReactNode;
  wide?: boolean;
}): React.ReactNode {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="modal-title"
      aria-describedby={description ? 'modal-description' : undefined}
      className={`m-auto max-h-[90dvh] w-[calc(100%-2rem)] overflow-hidden rounded-xl border border-border bg-surface p-0 text-foreground shadow-2xl backdrop:bg-slate-950/55 ${wide ? 'max-w-4xl' : 'max-w-2xl'}`}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === dialogRef.current) onClose();
      }}
    >
      <div className="flex max-h-[90dvh] flex-col">
        <div className="flex shrink-0 items-start justify-between gap-4 border-b px-5 py-4 sm:px-6">
          <div>
            <h2 id="modal-title" className="text-lg font-semibold">
              {title}
            </h2>
            {description ? (
              <p id="modal-description" className="mt-1 text-sm leading-relaxed text-muted">
                {description}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            className="grid size-10 shrink-0 place-items-center rounded-lg text-muted hover:bg-surface-subtle hover:text-foreground"
            aria-label="Fechar"
            onClick={onClose}
          >
            <IconX className="size-5" aria-hidden="true" />
          </button>
        </div>
        {children ? (
          <div className="min-h-0 flex-1 overflow-y-auto p-5 sm:p-6">{children}</div>
        ) : null}
        {footer ? (
          <div className="flex shrink-0 flex-col-reverse gap-2 border-t bg-surface px-5 py-4 sm:flex-row sm:justify-end sm:px-6">
            {footer}
          </div>
        ) : null}
      </div>
    </dialog>
  );
}
