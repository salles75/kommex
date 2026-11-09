'use client';

import { IconFileInvoice } from '@tabler/icons-react';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { InlineAlert } from '@/components/ui/feedback';
import { usePermission } from '@/lib/access';
import { ApiError, apiFetch } from '@/lib/api';
import { createIdempotencyKey } from '@/lib/idempotency';
import { describeFailure } from '@/lib/failure';

export function EmitReturnNote({
  salesReturnId,
  purchaseReturnId,
  hint,
}: {
  salesReturnId?: string;
  purchaseReturnId?: string;
  hint: string;
}): React.ReactNode {
  const issue = usePermission('fiscal.issue');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  if (!issue.allowed) return null;

  async function emit() {
    setBusy(true);
    setFailure(null);
    try {
      const document = await apiFetch<{
        status: string;
        number: number | null;
        providerProtocol: string | null;
      }>('fiscal/documents/returns', {
        method: 'POST',
        body: JSON.stringify({
          salesReturnId,
          purchaseReturnId,
          idempotencyKey: createIdempotencyKey(),
        }),
      });
      setDone(
        document.status === 'AUTHORIZED'
          ? `Nota de devolução autorizada${document.number ? ` nº ${document.number}` : ''}. Protocolo ${document.providerProtocol ?? 'sem protocolo'}.`
          : 'A nota de devolução ficou na fila e ainda não foi autorizada.',
      );
    } catch (error) {
      setFailure(
        describeFailure(error, 'Não foi possível emitir a nota de devolução.',)
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      {hint ? <p className="text-sm text-muted">{hint}</p> : null}
      {failure ? <InlineAlert tone="danger">{failure}</InlineAlert> : null}
      {done ? <InlineAlert tone="success">{done}</InlineAlert> : null}
      <Button type="button" className="w-full" onClick={() => void emit()} disabled={busy || Boolean(done)}>
        <IconFileInvoice className="size-4" />
        {busy ? 'Emitindo...' : 'Emitir nota de devolução'}
      </Button>
    </div>
  );
}
