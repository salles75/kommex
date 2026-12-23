'use client';

import { IconCircleCheck, IconLoader2, IconX } from '@tabler/icons-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useRef, useState } from 'react';
import { useFormStatus } from 'react-dom';

import { Button, type ButtonProps } from '@/components/ui/button';
import { ConfirmModal } from '@/components/ui/confirm-modal';
import { InlineAlert } from '@/components/ui/feedback';

/** Botão de envio que mostra carregamento enquanto a ação do servidor roda. */
export function SubmitButton({
  children,
  pendingLabel = 'Salvando...',
  ...props
}: ButtonProps & { pendingLabel?: string }): React.ReactNode {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" {...props} disabled={pending || props.disabled}>
      {pending ? (
        <>
          <IconLoader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
          {pendingLabel}
        </>
      ) : (
        children
      )}
    </Button>
  );
}

/** Pede confirmação antes de enviar o formulário em que está. */
export function ConfirmSubmit({
  label,
  title,
  message,
  confirmLabel,
  danger = false,
  variant,
  className,
}: {
  label: React.ReactNode;
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  variant?: ButtonProps['variant'];
  className?: string;
}): React.ReactNode {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLSpanElement>(null);
  const { pending } = useFormStatus();
  const form = (): HTMLFormElement | null => anchor.current?.closest('form') ?? null;
  return (
    <>
      <span ref={anchor} hidden />
      <Button
        variant={variant ?? (danger ? 'danger' : 'secondary')}
        className={className}
        disabled={pending}
        onClick={() => {
          const target = form();
          if (target && !target.reportValidity()) return;
          setOpen(true);
        }}
      >
        {pending ? <IconLoader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : null}
        {label}
      </Button>
      <ConfirmModal
        open={open}
        title={title}
        description={message}
        confirmLabel={confirmLabel ?? (typeof label === 'string' ? label : 'Confirmar')}
        danger={danger}
        onClose={() => setOpen(false)}
        onConfirm={() => {
          setOpen(false);
          form()?.requestSubmit();
        }}
      />
    </>
  );
}

/** Mostra o retorno da última ação (?ok= ou ?erro=) e some ao fechar. */
export function Flash(): React.ReactNode {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const ok = params.get('ok');
  const error = params.get('erro');
  if (!ok && !error) return null;
  function dismiss(): void {
    const next = new URLSearchParams(params.toString());
    next.delete('ok');
    next.delete('erro');
    const query = next.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }
  return (
    <div className="mb-6 flex items-start gap-3">
      <div className="min-w-0 flex-1">
        {error ? (
          <InlineAlert>{error}</InlineAlert>
        ) : (
          <InlineAlert tone="success">
            <span className="inline-flex items-center gap-2">
              <IconCircleCheck className="size-4 shrink-0" aria-hidden="true" />
              {ok}
            </span>
          </InlineAlert>
        )}
      </div>
      <button
        type="button"
        className="grid size-10 shrink-0 place-items-center rounded-full text-muted hover:bg-surface-subtle hover:text-foreground"
        aria-label="Fechar aviso"
        onClick={dismiss}
      >
        <IconX className="size-4" aria-hidden="true" />
      </button>
    </div>
  );
}
