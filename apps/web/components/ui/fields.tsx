import {
  forwardRef,
  useState,
  useId,
  type InputHTMLAttributes,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';

import { cn } from '@/lib/styles';

const controlClass =
  'min-h-11 w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm text-foreground placeholder:text-muted/70 hover:border-primary/40 focus:border-primary disabled:cursor-not-allowed disabled:opacity-60';

const PASSWORD_MEMORY = new Set(['current-password', 'new-password']);

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  function Input({ className, autoComplete, readOnly, onFocus, onPointerDown, type, inputMode, spellCheck, ...props }, ref) {
    const remember = type === 'password' || (autoComplete != null && PASSWORD_MEMORY.has(autoComplete));
    const [suppressHistory, setSuppressHistory] = useState(!remember && !readOnly);
    function allowTyping(target: HTMLInputElement): void {
      if (!suppressHistory) return;
      target.readOnly = false;
      setSuppressHistory(false);
    }
    return (
      <input
        ref={ref}
        {...props}
        type={type === 'url' || type === 'search' ? 'text' : type}
        inputMode={inputMode ?? (type === 'url' ? 'url' : undefined)}
        autoComplete={remember ? autoComplete : 'off'}
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={spellCheck ?? false}
        readOnly={Boolean(readOnly) || suppressHistory}
        data-1p-ignore={remember ? undefined : 'true'}
        data-lpignore={remember ? undefined : 'true'}
        onPointerDown={(event) => {
          allowTyping(event.currentTarget);
          onPointerDown?.(event);
        }}
        onFocus={(event) => {
          allowTyping(event.currentTarget);
          onFocus?.(event);
        }}
        className={cn(controlClass, className)}
      />
    );
  },
);

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(
  function Select({ className, style, ...props }, ref) {
    return (
      <select
        ref={ref}
        className={cn(controlClass, 'field-sizing-fixed max-w-full min-w-0', className)}
        style={{ paddingLeft: '0.75rem', paddingRight: '2.5rem', ...style }}
        {...props}
      />
    );
  },
);

export const Textarea = forwardRef<
  HTMLTextAreaElement,
  TextareaHTMLAttributes<HTMLTextAreaElement>
>(function Textarea({ className, readOnly, onFocus, onPointerDown, spellCheck, ...props }, ref) {
  const [suppressHistory, setSuppressHistory] = useState(!readOnly);
  function allowTyping(target: HTMLTextAreaElement): void {
    if (!suppressHistory) return;
    target.readOnly = false;
    setSuppressHistory(false);
  }
  return (
    <textarea
      ref={ref}
      {...props}
      autoComplete="off"
      autoCorrect="off"
      autoCapitalize="off"
      spellCheck={spellCheck ?? false}
      readOnly={Boolean(readOnly) || suppressHistory}
      data-1p-ignore="true"
      data-lpignore="true"
      onPointerDown={(event) => {
        allowTyping(event.currentTarget);
        onPointerDown?.(event);
      }}
      onFocus={(event) => {
        allowTyping(event.currentTarget);
        onFocus?.(event);
      }}
      className={cn(controlClass, 'min-h-24 resize-y', className)}
    />
  );
});

export function Field({
  id,
  label,
  hint,
  info,
  error,
  required,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  info?: React.ReactNode;
  error?: string;
  required?: boolean;
  children: React.ReactNode;
}): React.ReactNode {
  return (
    <div className="min-w-0">
      <div className="mb-1.5 flex items-center gap-1.5">
        <label htmlFor={id} className="text-sm font-medium">
          {label}
          {required ? <span aria-hidden="true"> *</span> : null}
        </label>
        {info ? <FieldHelp label={label}>{info}</FieldHelp> : null}
      </div>
      {children}
      {error ? (
        <p className="mt-1.5 text-sm text-danger" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="mt-1.5 text-xs text-muted">{hint}</p>
      ) : null}
    </div>
  );
}

export function FieldHelp({ label, children }: { label: string; children: React.ReactNode }): React.ReactNode {
  const noteId = useId();

  return (
    <span className="group/help relative inline-flex">
      <button
        type="button"
        className="grid size-4 place-items-center rounded-full border border-border text-[0.65rem] font-semibold leading-none text-muted hover:border-primary hover:text-primary"
        aria-label={`O que significa ${label}`}
        aria-describedby={noteId}
      >
        ?
      </button>
      <span className="pointer-events-none invisible absolute top-full left-0 z-30 pt-1 opacity-0 group-hover/help:pointer-events-auto group-hover/help:visible group-hover/help:opacity-100 group-focus-within/help:pointer-events-auto group-focus-within/help:visible group-focus-within/help:opacity-100">
        <span
          id={noteId}
          role="tooltip"
          className="block w-[min(18rem,calc(100vw-2.5rem))] rounded-xl border border-border bg-surface p-3 text-left text-xs leading-relaxed font-normal text-muted shadow-card"
        >
          {children}
        </span>
      </span>
    </span>
  );
}
