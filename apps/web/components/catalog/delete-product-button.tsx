'use client';

import { IconTrash } from '@tabler/icons-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { ConfirmModal } from '@/components/ui/confirm-modal';
import { ApiError, apiFetch } from '@/lib/api';
import { usePermission } from '@/lib/access';
import { describeFailure } from '@/lib/failure';

export function DeleteProductButton({
  productId,
  productName,
  compact = false,
  onDeleted,
}: {
  productId: string;
  productName: string;
  compact?: boolean;
  onDeleted?: () => void | Promise<void>;
}): React.ReactNode {
  const access = usePermission('catalog.delete');
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!access.allowed) return null;

  async function remove() {
    setSubmitting(true);
    setError(null);
    try {
      await apiFetch(`products/${encodeURIComponent(productId)}`, { method: 'DELETE' });
      setOpen(false);
      if (onDeleted) await onDeleted();
      else router.push('/produtos');
    } catch (caught) {
      setError(describeFailure(caught, 'Não foi possível excluir o produto.'));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <Button
        variant={compact ? 'ghost' : 'danger'}
        className={
          compact
            ? 'min-h-9 px-3 text-danger-solid hover:bg-danger-soft hover:text-danger-solid'
            : undefined
        }
        aria-label={`Excluir produto ${productName}`}
        onClick={() => {
          setError(null);
          setOpen(true);
        }}
      >
        <IconTrash className="size-4" />
        Excluir
      </Button>
      <ConfirmModal
        open={open}
        title="Excluir produto"
        description={`${productName} sai do cadastro. Se ele já entrou em venda, compra, estoque, nota ou anúncio, a exclusão é recusada e o caminho é marcá-lo como fora de venda.`}
        confirmLabel="Excluir produto"
        pendingLabel="Excluindo..."
        submitting={submitting}
        error={error}
        danger
        onClose={() => setOpen(false)}
        onConfirm={remove}
      />
    </>
  );
}
