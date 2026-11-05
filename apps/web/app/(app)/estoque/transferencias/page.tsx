'use client';

import { IconArrowsLeftRight, IconEye, IconPlus, IconSearch } from '@tabler/icons-react';
import Link from 'next/link';
import { useCallback, useMemo, useState } from 'react';

import { InventoryNav } from '@/components/layout/inventory-nav';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/feedback';
import { Field, Input, Select } from '@/components/ui/fields';
import { Badge, Card, PageHeader } from '@/components/ui/page';
import { apiFetch, normalizeTransfers } from '@/lib/api';
import { formatDate, formatNumber, humanizeStatus } from '@/lib/format';
import { useResource } from '@/lib/use-resource';

function tone(status: string): 'neutral' | 'success' | 'warning' | 'danger' {
  if (status === 'COMPLETED') return 'success';
  if (status === 'CANCELED') return 'danger';
  return 'warning';
}

export default function TransfersPage(): React.ReactNode {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('ALL');
  const loader = useCallback(
    async () => normalizeTransfers(await apiFetch('inventory/transfers')),
    [],
  );
  const { data, error, loading, reload } = useResource(loader, 'inventory/transfers');
  const filtered = useMemo(
    () =>
      (data ?? []).filter((transfer) => {
        const term = search.trim().toLocaleLowerCase('pt-BR');
        return (
          (!term ||
            [transfer.number, transfer.fromWarehouseName, transfer.toWarehouseName]
              .filter(Boolean)
              .some((value) => value?.toLocaleLowerCase('pt-BR').includes(term))) &&
          (status === 'ALL' || transfer.status === status)
        );
      }),
    [data, search, status],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Transferências"
        description="Move quantidade de um depósito para outro. O saldo só muda quando a transferência é concluída."
        actions={
          <>
            <Button variant="secondary" asChild>
              <Link href="/estoque">Voltar ao estoque</Link>
            </Button>
            <Button asChild>
              <Link href="/estoque/transferencias/nova">
                <IconPlus className="size-4" />
                Nova transferência
              </Link>
            </Button>
          </>
        }
      />
      <InventoryNav />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
      <Card>
        <div className="grid items-end gap-3 border-b p-4 sm:p-5 lg:grid-cols-[minmax(16rem,1fr)_14rem_auto]">
          <Field id="transfer-search" label="Buscar">
            <div className="relative">
              <IconSearch className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
              <Input
                id="transfer-search"
                type="search"
                className="pl-9"
                placeholder="Número ou depósito"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>
          </Field>
          <Field id="transfer-status" label="Situação">
            <Select
              id="transfer-status"
              value={status}
              onChange={(event) => setStatus(event.target.value)}
            >
              <option value="ALL">Todas</option>
              <option value="DRAFT">Rascunho</option>
              <option value="COMPLETED">Concluída</option>
              <option value="CANCELED">Cancelada</option>
            </Select>
          </Field>
          <p className="pb-2.5 text-sm text-muted">
            {filtered.length} {filtered.length === 1 ? 'registro' : 'registros'}
          </p>
        </div>
        {loading ? <LoadingState label="Carregando transferências..." /> : null}
        {error ? <ErrorState message={error} onRetry={reload} /> : null}
        {data && !data.length ? (
          <EmptyState
            title="Nenhuma transferência"
            message="Crie um rascunho e conclua para mover o saldo entre depósitos."
            action={
              <Button asChild>
                <Link href="/estoque/transferencias/nova">
                  <IconArrowsLeftRight className="size-4" />
                  Nova transferência
                </Link>
              </Button>
            }
          />
        ) : null}
        {filtered.map((transfer) => (
          <article
            key={transfer.id}
            className="flex items-start justify-between gap-4 border-t p-4 sm:px-6"
          >
            <div>
              <Link
                href={`/estoque/transferencias/${transfer.id}`}
                className="font-semibold hover:text-primary"
              >
                {transfer.number}
              </Link>
              <p className="mt-0.5 text-sm text-muted">
                {transfer.fromWarehouseName} → {transfer.toWarehouseName}
              </p>
              <p className="mt-1 text-xs text-muted">
                {formatNumber(transfer.items.reduce((sum, item) => sum + item.quantity, 0))} un. ·{' '}
                {formatDate(transfer.createdAt)}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Badge tone={tone(transfer.status)}>{humanizeStatus(transfer.status)}</Badge>
              <Button variant="ghost" asChild className="min-h-9 px-3">
                <Link href={`/estoque/transferencias/${transfer.id}`}>
                  <IconEye className="size-4" />
                </Link>
              </Button>
            </div>
          </article>
        ))}
      </Card>
      <Card className="h-fit border-primary/30 bg-primary-soft p-5">
        <h2 className="font-semibold">Como funciona</h2>
        <div className="mt-3 space-y-3 text-sm leading-relaxed text-muted">
          <p>1. O rascunho guarda origem, destino e quantidades. O saldo não muda.</p>
          <p>2. Concluir tira da origem e coloca no destino de uma vez.</p>
          <p>3. Cancelar o rascunho não movimenta estoque.</p>
        </div>
      </Card>
      </div>
    </div>
  );
}
