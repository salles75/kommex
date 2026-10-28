'use client';

import Link from 'next/link';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { InlineAlert } from '@/components/ui/feedback';
import { usePermission } from '@/lib/access';
import { ApiError, apiFetch } from '@/lib/api';
import type { FiscalDocument } from '@/lib/screen-data';

export function IssueSaleNote({
  salesOrderId,
  fiscalHref,
}: {
  salesOrderId: string;
  fiscalHref?: string;
}): React.ReactNode {
  const issue = usePermission('fiscal.issue');
  const [busy, setBusy] = useState<'NFCE' | 'NFE' | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [done, setDone] = useState<FiscalDocument | null>(null);

  if (!issue.allowed) return null;

  async function emit(kind: 'NFCE' | 'NFE') {
    setBusy(kind);
    setFailure(null);
    try {
      const document = await apiFetch<FiscalDocument>('fiscal/documents', {
        method: 'POST',
        body: JSON.stringify({
          salesOrderId,
          kind,
          idempotencyKey: crypto.randomUUID(),
        }),
      });
      setDone(document);
    } catch (error) {
      setFailure(error instanceof ApiError ? error.message : 'Não foi possível emitir.');
    } finally {
      setBusy(null);
    }
  }

  const printKind = done?.kind === 'NFE' ? 'INVOICE' : 'RECEIPT';

  return (
    <div className="space-y-2">
      {failure ? <InlineAlert tone="danger">{failure}</InlineAlert> : null}
      {done ? (
        <div className="space-y-2">
          <InlineAlert tone="success">
            {done.status === 'AUTHORIZED'
              ? `Documento autorizado em homologação. Protocolo ${done.providerProtocol ?? 'sem protocolo'}.`
              : 'Documento ficou na fila. A homologação ainda espera o provedor e não é a nota oficial da SEFAZ.'}
          </InlineAlert>
          <Button
            type="button"
            variant="secondary"
            onClick={() =>
              window.open(`/imprimir/venda/${salesOrderId}?kind=${printKind}`, '_blank', 'noopener')
            }
          >
            Imprimir
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {fiscalHref ? (
            <Button asChild>
              <Link href={fiscalHref}>Abrir no Fiscal</Link>
            </Button>
          ) : null}
          <Button type="button" disabled={busy !== null} onClick={() => void emit('NFCE')}>
            {busy === 'NFCE' ? 'Emitindo...' : 'Emitir NFC-e'}
          </Button>
          <Button
            type="button"
            variant="secondary"
            disabled={busy !== null}
            onClick={() => void emit('NFE')}
          >
            {busy === 'NFE' ? 'Emitindo...' : 'Emitir NF-e'}
          </Button>
        </div>
      )}
    </div>
  );
}
