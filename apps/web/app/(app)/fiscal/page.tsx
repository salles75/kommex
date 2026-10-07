'use client';

import Link from 'next/link';
import { useCallback, useState } from 'react';

import { Button } from '@/components/ui/button';
import { ErrorState, InlineAlert, LoadingState } from '@/components/ui/feedback';
import { Field, Input, Select } from '@/components/ui/fields';
import { PageHeader } from '@/components/ui/page';
import { usePermission } from '@/lib/access';
import { ApiError, apiFetch } from '@/lib/api';
import { formatCurrency } from '@/lib/format';
import { fiscalResource, loadFiscalDocuments, type FiscalDocument } from '@/lib/screen-data';
import { useResource } from '@/lib/use-resource';

export default function FiscalPage(): React.ReactNode {
  const loader = useCallback(() => loadFiscalDocuments(), []);
  const issuePermission = usePermission('fiscal.issue');
  const cancelPermission = usePermission('fiscal.cancel');
  const { data, error, loading, reload } = useResource(loader, fiscalResource);
  const [failure, setFailure] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function issue(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setFailure(null);
    setNotice(null);
    try {
      const document = await apiFetch<FiscalDocument & { code?: string }>('fiscal/documents', {
        method: 'POST',
        body: JSON.stringify({
          salesOrderId: String(form.get('salesOrderId') ?? ''),
          kind: String(form.get('kind') ?? 'NFCE'),
          idempotencyKey: crypto.randomUUID(),
        }),
      });
      setNotice(
        document.status === 'AUTHORIZED'
          ? `Documento autorizado em homologação. Protocolo ${document.providerProtocol}.`
          : 'Documento ficou na fila. Configure FISCAL_PROVIDER=sandbox só em homologação, ou conecte um provedor.',
      );
      await reload();
    } catch (issueError) {
      setFailure(issueError instanceof ApiError ? issueError.message : 'Não foi possível emitir.');
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Fiscal"
        description="NFC-e no varejo e NF-e no atacado. Nota rejeitada não marca o pedido como faturado."
      />
      {loading ? <LoadingState label="Carregando documentos..." /> : null}
      {error ? <ErrorState message={error} onRetry={reload} /> : null}
      {failure ? <InlineAlert tone="danger">{failure}</InlineAlert> : null}
      {notice ? <InlineAlert tone="success">{notice}</InlineAlert> : null}
      <InlineAlert>
        A memória de ICMS, PIS e COFINS é uma estimativa interna baseada somente nas alíquotas
        cadastradas. Ela não é XML SEFAZ, não representa apuração legal e deve ser validada pelo
        contador.
      </InlineAlert>
      {data ? (
        <>
          {issuePermission.allowed ? (
          <form
            className="surface-enter grid gap-3 rounded-xl border border-border bg-surface p-4 sm:grid-cols-2"
            onSubmit={(event) => void issue(event)}
          >
            <Field id="fiscal-order" label="ID do pedido confirmado">
              <Input id="fiscal-order" name="salesOrderId" required />
            </Field>
            <Field id="fiscal-kind" label="Documento">
              <Select id="fiscal-kind" name="kind" defaultValue="NFCE">
                <option value="NFCE">NFC-e (cupom)</option>
                <option value="NFE">NF-e (nota)</option>
              </Select>
            </Field>
            <div className="flex sm:col-span-2 sm:justify-end">
              <Button type="submit">Emitir</Button>
            </div>
          </form>
          ) : (
            <p className="text-sm text-muted">Sua função não emite documento fiscal.</p>
          )}
          <ul className="surface-enter divide-y rounded-xl border border-border bg-surface">
            {data.map((document) => (
              <li
                key={document.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm"
              >
                <span>
                  {document.kind} {document.number ?? 's/n'}
                  <span className="ml-2 text-muted">{document.status}</span>
                  <span className="mt-1 block text-xs text-muted">
                    Base {formatCurrency(Number(document.taxBaseTotal ?? 0))}
                    {' · '}ICMS{' '}
                    {document.icmsTotal == null
                      ? 'não calculado'
                      : formatCurrency(Number(document.icmsTotal))}
                    {' · '}PIS{' '}
                    {document.pisTotal == null
                      ? 'não calculado'
                      : formatCurrency(Number(document.pisTotal))}
                    {' · '}COFINS{' '}
                    {document.cofinsTotal == null
                      ? 'não calculado'
                      : formatCurrency(Number(document.cofinsTotal))}
                  </span>
                </span>
                <span className="flex gap-2">
                  <Button variant="secondary" asChild>
                    <Link
                      href={`/imprimir/venda/${document.salesOrderId}?kind=${document.kind === 'NFE' ? 'INVOICE' : 'RECEIPT'}`}
                    >
                      Imprimir
                    </Link>
                  </Button>
                  {document.status === 'AUTHORIZED' && cancelPermission.allowed ? (
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() =>
                        void apiFetch(`fiscal/documents/${document.id}/cancel`, {
                          method: 'POST',
                        }).then(() => reload())
                      }
                    >
                      Cancelar
                    </Button>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}
