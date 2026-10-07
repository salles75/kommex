'use client';

import { IconArrowLeft, IconPencil } from '@tabler/icons-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback } from 'react';

import { DetailGrid, DetailItem } from '@/components/forms/form-layout';
import { Button } from '@/components/ui/button';
import { ErrorState, LoadingState } from '@/components/ui/feedback';
import { Badge, Card, PageHeader } from '@/components/ui/page';
import { apiFetch, normalizeSupplier } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { useResource } from '@/lib/use-resource';

const taxPayerLabels = {
  CONTRIBUTOR: 'Contribuinte',
  EXEMPT: 'Isento',
  NON_CONTRIBUTOR: 'Não contribuinte',
};

export default function SupplierDetailPage(): React.ReactNode {
  const { id } = useParams<{ id: string }>();
  const loader = useCallback(
    async () => normalizeSupplier(await apiFetch(`suppliers/${encodeURIComponent(id)}`)),
    [id],
  );
  const { data, error, loading, reload } = useResource(loader, `suppliers/${id}`);

  return (
    <div className="space-y-6">
      <PageHeader
        title={data?.name ?? 'Detalhes do fornecedor'}
        description={data?.code ? `Código ${data.code}` : 'Cadastro completo do fornecedor.'}
        actions={
          <>
            <Button variant="secondary" asChild>
              <Link href="/fornecedores">
                <IconArrowLeft className="size-4" />
                Voltar
              </Link>
            </Button>
            {data ? (
              <Button asChild>
                <Link href={`/fornecedores/${encodeURIComponent(id)}/editar`}>
                  <IconPencil className="size-4" />
                  Editar
                </Link>
              </Button>
            ) : null}
          </>
        }
      />
      {loading ? <LoadingState label="Carregando fornecedor..." /> : null}
      {error ? <ErrorState message={error} onRetry={reload} /> : null}
      {data ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card className="p-5 sm:p-6">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-lg font-semibold">Identificação</h2>
              <Badge
                tone={
                  data.status === 'ACTIVE'
                    ? 'success'
                    : data.status === 'BLOCKED'
                      ? 'danger'
                      : 'neutral'
                }
              >
                {data.status === 'ACTIVE'
                  ? 'Ativo'
                  : data.status === 'BLOCKED'
                    ? 'Bloqueado'
                    : 'Inativo'}
              </Badge>
            </div>
            <DetailGrid>
              <DetailItem
                label="Tipo"
                value={data.kind === 'COMPANY' ? 'Pessoa jurídica' : 'Pessoa física'}
              />
              <DetailItem label="CPF ou CNPJ" value={data.document} />
              <DetailItem label="Nome ou razão social" value={data.name} />
              <DetailItem label="Nome fantasia" value={data.tradeName} />
            </DetailGrid>
          </Card>
          <Card className="p-5 sm:p-6">
            <h2 className="text-lg font-semibold">Contato</h2>
            <DetailGrid>
              <DetailItem label="Pessoa de contato" value={data.contactName} />
              <DetailItem label="E-mail" value={data.email} />
              <DetailItem label="Telefone" value={data.phone} />
              <DetailItem label="Celular" value={data.mobile} />
            </DetailGrid>
          </Card>
          <Card className="p-5 sm:p-6">
            <h2 className="text-lg font-semibold">Endereço</h2>
            <DetailGrid>
              <DetailItem label="CEP" value={data.zipCode} />
              <DetailItem label="Logradouro" value={data.street} />
              <DetailItem label="Número" value={data.number} />
              <DetailItem label="Complemento" value={data.complement} />
              <DetailItem label="Bairro" value={data.district} />
              <DetailItem
                label="Cidade/UF"
                value={[data.city, data.state].filter(Boolean).join(' / ')}
              />
              <DetailItem label="País" value={data.country} />
            </DetailGrid>
          </Card>
          <Card className="p-5 sm:p-6">
            <h2 className="text-lg font-semibold">Fiscal</h2>
            <DetailGrid>
              <DetailItem label="Tipo de contribuinte" value={taxPayerLabels[data.taxPayerType]} />
              <DetailItem label="Inscrição estadual" value={data.stateRegistration} />
              <DetailItem label="Inscrição municipal" value={data.municipalRegistration} />
            </DetailGrid>
          </Card>
          <Card className="p-5 sm:p-6 lg:col-span-2">
            <h2 className="text-lg font-semibold">Observações</h2>
            <p className="mt-4 whitespace-pre-wrap text-sm text-muted">
              {data.notes ?? 'Nenhuma observação.'}
            </p>
            <div className="mt-5 border-t pt-4 text-xs text-muted">
              Criado em {formatDate(data.createdAt)} · Atualizado em {formatDate(data.updatedAt)}
            </div>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
