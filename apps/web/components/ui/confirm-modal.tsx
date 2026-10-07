'use client';

import { Button } from './button';
import { InlineAlert } from './feedback';
import { Modal } from './modal';

export function ConfirmModal({
  open,
  title,
  description,
  confirmLabel,
  pendingLabel = 'Processando...',
  submitting,
  error,
  danger = false,
  onClose,
  onConfirm,
  children,
}: {
  open: boolean;
  title: string;
  description?: string;
  confirmLabel: string;
  pendingLabel?: string;
  submitting?: boolean;
  error?: string | null;
  danger?: boolean;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
  children?: React.ReactNode;
}): React.ReactNode {
  return (
    <Modal
      open={open}
      title={title}
      description={description}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Voltar
          </Button>
          <Button
            variant={danger ? 'danger' : 'primary'}
            onClick={() => void onConfirm()}
            disabled={submitting}
          >
            {submitting ? pendingLabel : confirmLabel}
          </Button>
        </>
      }
    >
      {error ? <InlineAlert>{error}</InlineAlert> : null}
      {children}
    </Modal>
  );
}
