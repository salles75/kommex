'use client';

import Link from 'next/link';
import { useState } from 'react';

import { fiscalScenario, type FiscalDocumentKind } from '@kommex/contracts';

import { Button } from '@/components/ui/button';
import { InlineAlert } from '@/components/ui/feedback';
import { usePermission } from '@/lib/access';
import { ApiError, apiFetch } from '@/lib/api';
import { createIdempotencyKey } from '@/lib/idempotency';
import type { FiscalDocument } from '@/lib/screen-data';
import { describeFailure } from '@/lib/failure';

export function saleFiscalScenario(order: {
  channel?: string | null;
  carrierName?: string | null;
  customerTaxPayerType?: 'CONTRIBUTOR' | 'EXEMPT' | 'NON_CONTRIBUTOR' | null;
  customerState?: string | null;
  issuerState?: string | null;
}): { kind: FiscalDocumentKind; reason: string } {
  const channel = order.channel === 'COUNTER' || order.channel === 'FIELD' ? order.channel : 'ORDER';
  return fiscalScenario({
    channel,
    carrierName: order.carrierName,
    customer: { taxPayerType: order.customerTaxPayerType ?? null },
    customerState: order.customerState,
    issuerState: order.issuerState,
  });
}

export function IssueSaleNote({
  salesOrderId,
  fiscalHref,
  kind,
  reason,
}: {
  salesOrderId: string;
  fiscalHref?: string;
  kind?: FiscalDocumentKind;
  reason?: string;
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
          idempotencyKey: createIdempotencyKey(),
        }),
      });
      setDone(document);
    } catch (error) {
      setFailure(describeFailure(error, 'Não foi possível emitir.'));
    } finally {
      setBusy(null);
    }
  }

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
              window.open(`/imprimir/fiscal/${done.id}`, '_blank', 'noopener')
            }
          >
            Imprimir
          </Button>
        </div>
      ) : (
        <div className="space-y-2">
          {reason ? <p className="text-xs text-muted">{reason}</p> : null}
          <div className="flex flex-wrap gap-2">
            {fiscalHref ? (
              <Button asChild>
                <Link href={fiscalHref}>Abrir no Fiscal</Link>
              </Button>
            ) : null}
            {!kind || kind === 'NFCE' ? (
              <Button type="button" disabled={busy !== null} onClick={() => void emit('NFCE')}>
                {busy === 'NFCE' ? 'Emitindo...' : 'Emitir NFC-e'}
              </Button>
            ) : null}
            {!kind || kind === 'NFE' ? (
              <Button
                type="button"
                variant={kind === 'NFE' ? 'primary' : 'secondary'}
                disabled={busy !== null}
                onClick={() => void emit('NFE')}
              >
                {busy === 'NFE' ? 'Emitindo...' : 'Emitir NF-e'}
              </Button>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
