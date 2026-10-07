'use client';

import { IconArrowLeft, IconPencil } from '@tabler/icons-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback } from 'react';

import { DetailGrid, DetailItem } from '@/components/forms/form-layout';
import { Button } from '@/components/ui/button';
import { ErrorState, LoadingState } from '@/components/ui/feedback';
import { Badge, Card, PageHeader } from '@/components/ui/page';
import { apiFetch, normalizeCustomer } from '@/lib/api';
import { formatCurrency, formatDate } from '@/lib/format';
import { useResource } from '@/lib/use-resource';

export default function CustomerDetailPage(): React.ReactNode {
  const { id } = useParams<{ id: string }>();
  const loader = useCallback(
    async () => normalizeCustomer(await apiFetch(`customers/${encodeURIComponent(id)}`)),
    [id],
  );
  const { data, error, loading, reload } = useResource(loader, `customers/${id}`);

  return (
    <div className="space-y-6">
      <PageHeader
        title={data?.name ?? 'Detalhes do cliente'}
        description={data?.code ? `Código ${data.code}` : 'Cadastro completo do cliente.'}
        actions={
          <>
            <Button variant="secondary" asChild>
              <Link href="/clientes">
                <IconArrowLeft className="size-4" />
                Voltar
              </Link>
            </Button>
            {data ? (
              <Button asChild>
                <Link href={`/clientes/${id}/editar`}>
                  <IconPencil className="size-4" />
                  Editar
                </Link>
              </Button>
            ) : null}
          </>
        }
      />
      {loading ? <LoadingState label="Carregando cliente..." /> : null}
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
              <DetailItem label="Nome" value={data.name} />
              <DetailItem label="Nome fantasia" value={data.tradeName} />
            </DetailGrid>
          </Card>
          <Card className="p-5 sm:p-6">
            <h2 className="text-lg font-semibold">Contato</h2>
            <DetailGrid>
              <DetailItem label="Contato" value={data.contactName} />
              <DetailItem label="E-mail" value={data.email} />
              <DetailItem label="Telefone" value={data.phone} />
              <DetailItem label="Celular" value={data.mobile} />
              <DetailItem label="Nascimento" value={data.birthDate?.slice(0, 10)} />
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
            <h2 className="text-lg font-semibold">Comercial e fiscal</h2>
            <DetailGrid>
              <DetailItem label="Contribuinte" value={data.taxPayerType} />
              <DetailItem label="Inscrição estadual" value={data.stateRegistration} />
              <DetailItem label="Inscrição municipal" value={data.municipalRegistration} />
              <DetailItem label="Limite de crédito" value={formatCurrency(data.creditLimit)} />
              <DetailItem
                label="Prazo"
                value={data.paymentTermsDays != null ? `${data.paymentTermsDays} dias` : null}
              />
              <DetailItem label="Lista de preço" value={data.priceListName} />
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
