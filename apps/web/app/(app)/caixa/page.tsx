'use client';

import { useCallback, useState } from 'react';

import { Button } from '@/components/ui/button';
import { ErrorState, InlineAlert, LoadingState } from '@/components/ui/feedback';
import { Field, Input, Select } from '@/components/ui/fields';
import { Card, PageHeader } from '@/components/ui/page';
import { useAccess, usePermission } from '@/lib/access';
import { ApiError, apiFetch } from '@/lib/api';
import type { WarehouseView } from '@/lib/types';
import { cashResource, loadCash } from '@/lib/screen-data';
import { useResource } from '@/lib/use-resource';

export default function CashPage(): React.ReactNode {
  const loader = useCallback(() => loadCash(), []);
  const access = useAccess();
  const cashSession = usePermission('cash.session');
  const cashMovement = usePermission('cash.movement');
  const cashAny = usePermission('cash.session.any');
  const { data, error, loading, reload } = useResource(loader, cashResource);
  const [name, setName] = useState('Caixa 1');
  const [warehouseId, setWarehouseId] = useState('');
  const [opening, setOpening] = useState('0');
  const [counted, setCounted] = useState('');
  const [movementAmount, setMovementAmount] = useState('');
  const [movementReason, setMovementReason] = useState('');
  const [failure, setFailure] = useState<string | null>(null);
  const open = data?.sessions.find(
    (session) =>
      session.status === 'OPEN' &&
      (cashAny.allowed || session.openedBy === access.user?.id),
  );
  const warehouse = warehouseId || data?.warehouses[0]?.id || '';

  async function run(action: () => Promise<void>) {
    setFailure(null);
    try {
      await action();
      await reload();
    } catch (actionError) {
      setFailure(actionError instanceof ApiError ? actionError.message : 'Operação não concluída.');
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader title="Caixa" description="Abertura, sangria, suprimento e fechamento do turno." />
      {loading ? <LoadingState label="Carregando caixa..." /> : null}
      {error ? <ErrorState message={error} onRetry={reload} /> : null}
      {failure ? <InlineAlert tone="danger">{failure}</InlineAlert> : null}
      {data ? (
        <>
          <Card className="space-y-4 p-5 sm:p-6">
        <h2 className="text-sm font-semibold">Terminal</h2>
        <Field id="cash-name" label="Nome">
          <Input id="cash-name" value={name} onChange={(event) => setName(event.target.value)} />
        </Field>
        <Field id="cash-warehouse" label="Depósito">
          <Select id="cash-warehouse" value={warehouse} onChange={(event) => setWarehouseId(event.target.value)}>
            {data.warehouses.map((item: WarehouseView) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </Select>
        </Field>
        {cashSession.allowed ? (
        <Button
          type="button"
          onClick={() =>
            void run(async () => {
              const selected = data.warehouses.find((item) => item.id === warehouse);
              if (!selected) return;
              await apiFetch('cash/registers', {
                method: 'POST',
                body: JSON.stringify({
                  name,
                  warehouseId: selected.id,
                  branchId: selected.branchId,
                }),
              });
            })
          }
        >
          Criar terminal
        </Button>
        ) : (
          <p className="text-sm text-muted">Sua função não abre nem fecha caixa.</p>
        )}
          </Card>
          <Card className="space-y-4 p-5 sm:p-6">
        <h2 className="text-sm font-semibold">{open ? 'Turno aberto' : 'Abrir turno'}</h2>
        {open ? (
          <>
            <p className="text-sm text-muted">Fundo {open.openingAmount}</p>
            {cashMovement.allowed ? (
            <>
            <Field id="cash-move" label="Valor da sangria ou suprimento">
              <Input
                id="cash-move"
                value={movementAmount}
                onChange={(event) => setMovementAmount(event.target.value)}
              />
            </Field>
            <Field id="cash-reason" label="Motivo">
              <Input
                id="cash-reason"
                value={movementReason}
                onChange={(event) => setMovementReason(event.target.value)}
              />
            </Field>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() =>
                  void run(() =>
                    apiFetch(`cash/sessions/${open.id}/movements`, {
                      method: 'POST',
                      body: JSON.stringify({
                        kind: 'SUPPLY',
                        amount: Number(movementAmount),
                        reason: movementReason,
                      }),
                    }),
                  )
                }
              >
                Suprimento
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() =>
                  void run(() =>
                    apiFetch(`cash/sessions/${open.id}/movements`, {
                      method: 'POST',
                      body: JSON.stringify({
                        kind: 'WITHDRAWAL',
                        amount: Number(movementAmount),
                        reason: movementReason,
                      }),
                    }),
                  )
                }
              >
                Sangria
              </Button>
            </div>
            </>
            ) : null}
            {cashSession.allowed ? (
            <>
            <Field id="cash-counted" label="Dinheiro contado no fechamento">
              <Input id="cash-counted" value={counted} onChange={(event) => setCounted(event.target.value)} />
            </Field>
            <Button
              type="button"
              onClick={() =>
                void run(() =>
                  apiFetch(`cash/sessions/${open.id}/close`, {
                    method: 'POST',
                    body: JSON.stringify({ countedCash: Number(counted) }),
                  }),
                )
              }
            >
              Fechar turno
            </Button>
            </>
            ) : (
              <p className="text-sm text-muted">Sua função não fecha este caixa.</p>
            )}
          </>
        ) : cashSession.allowed ? (
          <>
            <Field id="cash-opening" label="Fundo de troco">
              <Input id="cash-opening" value={opening} onChange={(event) => setOpening(event.target.value)} />
            </Field>
            <Field id="cash-register" label="Terminal">
              <Select id="cash-register" defaultValue={data.registers[0]?.id}>
                {data.registers.map((register) => (
                  <option key={register.id} value={register.id}>
                    {register.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Button
              type="button"
              onClick={() =>
                void run(async () => {
                  const select = document.getElementById('cash-register') as HTMLSelectElement | null;
                  if (!select?.value) return;
                  await apiFetch('cash/sessions', {
                    method: 'POST',
                    body: JSON.stringify({
                      registerId: select.value,
                      openingAmount: Number(opening),
                      idempotencyKey: crypto.randomUUID(),
                    }),
                  });
                })
              }
            >
              Abrir turno
            </Button>
          </>
        ) : (
          <p className="text-sm text-muted">Sua função não abre caixa.</p>
        )}
          </Card>
        </>
      ) : null}
    </div>
  );
}
