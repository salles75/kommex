'use client';

import { useCallback, useState } from 'react';

import { Button } from '@/components/ui/button';
import { ErrorState, InlineAlert, LoadingState } from '@/components/ui/feedback';
import { Field, Input, Select } from '@/components/ui/fields';
import { Modal } from '@/components/ui/modal';
import { Card, PageHeader } from '@/components/ui/page';
import { usePermission } from '@/lib/access';
import { ApiError, apiFetch } from '@/lib/api';
import { formatCurrency, formatDate, humanizeStatus } from '@/lib/format';
import { cashResource, loadCash } from '@/lib/screen-data';
import { useResource } from '@/lib/use-resource';

type Dialog = 'terminal' | 'open' | 'supply' | 'withdrawal' | 'close' | null;

export default function CashPage(): React.ReactNode {
  const loader = useCallback(() => loadCash(), []);
  const sessionPermission = usePermission('cash.session');
  const movementPermission = usePermission('cash.movement');
  const { data, error, loading, reload } = useResource(loader, cashResource);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [registerId, setRegisterId] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const open = data?.sessions.find((session) => session.status === 'OPEN') ?? null;
  const selectedRegister = data?.registers.find((register) => register.id === (registerId || data.registers[0]?.id));
  const selectedWarehouse = warehouseId || data?.warehouses[0]?.id || '';

  async function run(action: () => Promise<unknown>, message: string) {
    setBusy(true);
    setFailure(null);
    try {
      await action();
      setDialog(null);
      await reload();
    } catch (caught) {
      setFailure(caught instanceof ApiError ? caught.message : message);
    } finally {
      setBusy(false);
    }
  }

  function amountOf(form: FormData, name: string): number {
    return Number(String(form.get(name) ?? '0').replace(',', '.'));
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Caixa"
        description="Terminal é o caixa físico. Turno é o período em que ele está aberto. Venda no balcão só entra com o turno aberto no mesmo depósito."
        actions={
          sessionPermission.allowed ? (
            <Button className="whitespace-nowrap" variant="secondary" onClick={() => setDialog('terminal')}>
              Novo terminal
            </Button>
          ) : null
        }
      />
      {loading ? <LoadingState label="Carregando caixa..." /> : null}
      {error ? <ErrorState message={error} onRetry={reload} /> : null}
      {failure ? <InlineAlert tone="danger">{failure}</InlineAlert> : null}
      {data ? (
        <>
          <section className="surface-enter grid gap-3 md:grid-cols-3">
            <Summary label="Terminais" value={String(data.registers.length)} detail="Um por ponto de venda." />
            <Summary
              label="Turno"
              value={open ? 'Aberto' : 'Fechado'}
              detail={open ? registerName(data.registers, open.registerId) : 'Nenhuma venda de balcão em dinheiro entra agora.'}
            />
            <Summary
              label="Último fechamento"
              value={money(data.sessions.find((session) => session.status === 'CLOSED')?.differenceCash ?? null, 'Sem fechamento')}
              detail="Diferença entre o dinheiro contado e o que o sistema esperava."
            />
          </section>

          <Card className="p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold">{open ? 'Turno aberto' : 'Nenhum turno aberto'}</h2>
                <p className="mt-1 max-w-xl text-sm text-muted">
                  {open
                    ? `Fundo de troco ${money(open.openingAmount)}. O valor esperado da gaveta aparece no fechamento, depois das vendas, suprimentos e sangrias.`
                    : 'Abra o turno com o dinheiro que já está na gaveta. Esse valor é o fundo de troco.'}
                </p>
              </div>
              {sessionPermission.allowed ? (
                <div className="flex flex-wrap gap-2">
                  {open ? (
                    <>
                      {movementPermission.allowed ? (
                        <>
                          <Button variant="secondary" onClick={() => setDialog('supply')}>
                            Suprimento
                          </Button>
                          <Button variant="secondary" onClick={() => setDialog('withdrawal')}>
                            Sangria
                          </Button>
                        </>
                      ) : null}
                      <Button onClick={() => setDialog('close')}>Fechar turno</Button>
                    </>
                  ) : (
                    <Button onClick={() => setDialog('open')} disabled={data.registers.length === 0}>
                      Abrir turno
                    </Button>
                  )}
                </div>
              ) : (
                <p className="text-sm text-muted">Sua função não abre nem fecha o caixa.</p>
              )}
            </div>
            {open ? (
              <dl className="mt-4 grid gap-3 sm:grid-cols-3">
                <Fact label="Terminal" value={registerName(data.registers, open.registerId)} />
                <Fact label="Aberto em" value={formatDate(open.openedAt)} />
                <Fact label="Fundo de troco" value={money(open.openingAmount)} />
              </dl>
            ) : data.registers.length === 0 ? (
              <p className="mt-4 text-sm text-muted">Crie um terminal antes de abrir o turno.</p>
            ) : null}
          </Card>

          <Card className="p-4">
            <h2 className="text-sm font-semibold">Terminais</h2>
            {data.registers.length === 0 ? (
              <p className="mt-3 text-sm text-muted">Nenhum terminal cadastrado.</p>
            ) : (
              <ul className="mt-3 divide-y">
                {data.registers.map((register) => (
                  <li key={register.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                    <span>
                      <span className="block font-medium">{register.name}</span>
                      <span className="text-xs text-muted">
                        {data.warehouses.find((warehouse) => warehouse.id === register.warehouseId)?.name ?? 'Depósito'}
                      </span>
                    </span>
                    {open?.registerId === register.id ? (
                      <span className="rounded-full bg-primary-soft px-2 py-1 text-xs font-semibold text-primary">Em uso</span>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card className="p-4">
            <h2 className="text-sm font-semibold">Histórico de turnos</h2>
            {data.sessions.length === 0 ? (
              <p className="mt-3 text-sm text-muted">Nenhum turno ainda.</p>
            ) : (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full min-w-[40rem] text-left text-sm">
                  <thead className="text-xs text-muted">
                    <tr>
                      <th className="py-2 font-medium">Quando</th>
                      <th className="py-2 font-medium">Terminal</th>
                      <th className="py-2 font-medium">Situação</th>
                      <th className="py-2 text-right font-medium">Fundo</th>
                      <th className="py-2 text-right font-medium">Esperado</th>
                      <th className="py-2 text-right font-medium">Contado</th>
                      <th className="py-2 text-right font-medium">Diferença</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.sessions.map((session) => (
                      <tr key={session.id} className="border-t">
                        <td className="py-2">{formatDate(session.openedAt)}</td>
                        <td className="py-2">{registerName(data.registers, session.registerId)}</td>
                        <td className="py-2">{humanizeStatus(session.status)}</td>
                        <td className="py-2 text-right tabular-nums">{money(session.openingAmount)}</td>
                        <td className="py-2 text-right tabular-nums">{money(session.expectedCash, '—')}</td>
                        <td className="py-2 text-right tabular-nums">{money(session.countedCash, '—')}</td>
                        <td className="py-2 text-right tabular-nums">{difference(session.differenceCash)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      ) : null}

      <Modal
        open={dialog === 'terminal'}
        title="Novo terminal"
        description="Dê um nome que a equipe reconheça, como Caixa 1, e escolha o depósito das vendas desse ponto."
        onClose={() => setDialog(null)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setDialog(null)} disabled={busy}>
              Cancelar
            </Button>
            <Button type="submit" form="cash-terminal" disabled={busy}>
              {busy ? 'Salvando...' : 'Criar terminal'}
            </Button>
          </>
        }
      >
        <form
          id="cash-terminal"
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            const warehouse = data?.warehouses.find((item) => item.id === String(form.get('warehouseId')));
            if (!warehouse) return;
            void run(
              () =>
                apiFetch('cash/registers', {
                  method: 'POST',
                  body: JSON.stringify({
                    branchId: warehouse.branchId,
                    warehouseId: warehouse.id,
                    name: String(form.get('name') ?? ''),
                  }),
                }),
              'Não foi possível criar o terminal.',
            );
          }}
        >
          <Field
            id="register-name"
            label="Nome"
            info="Como a equipe chama esse caixa. Serve para achar o turno certo quando existe mais de um ponto de venda."
          >
            <Input id="register-name" name="name" required placeholder="Caixa 1" />
          </Field>
          <Field
            id="register-warehouse"
            label="Depósito"
            info="As vendas deste terminal saem deste depósito. O turno aberto trava o PDV nesse mesmo depósito."
          >
            <Select
              id="register-warehouse"
              name="warehouseId"
              value={selectedWarehouse}
              onChange={(event) => setWarehouseId(event.target.value)}
            >
              {(data?.warehouses ?? []).map((warehouse) => (
                <option key={warehouse.id} value={warehouse.id}>
                  {warehouse.name}
                </option>
              ))}
            </Select>
          </Field>
        </form>
      </Modal>

      <Modal
        open={dialog === 'open'}
        title="Abrir turno"
        description="Conte o dinheiro que já está na gaveta e informe esse valor. Ele é o fundo de troco."
        onClose={() => setDialog(null)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setDialog(null)} disabled={busy}>
              Cancelar
            </Button>
            <Button type="submit" form="cash-open" disabled={busy || !selectedRegister}>
              {busy ? 'Abrindo...' : 'Abrir turno'}
            </Button>
          </>
        }
      >
        <form
          id="cash-open"
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (!selectedRegister) return;
            const form = new FormData(event.currentTarget);
            void run(
              () =>
                apiFetch('cash/sessions', {
                  method: 'POST',
                  body: JSON.stringify({
                    registerId: selectedRegister.id,
                    openingAmount: amountOf(form, 'openingAmount'),
                    idempotencyKey: crypto.randomUUID(),
                  }),
                }),
              'Não foi possível abrir o turno.',
            );
          }}
        >
          <Field
            id="cash-register"
            label="Terminal"
            info="O ponto de venda deste turno. A venda no balcão precisa usar o depósito deste terminal."
          >
            <Select
              id="cash-register"
              value={selectedRegister?.id ?? ''}
              onChange={(event) => setRegisterId(event.target.value)}
            >
              {(data?.registers ?? []).map((register) => (
                <option key={register.id} value={register.id}>
                  {register.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            id="opening-amount"
            label="Fundo de troco"
            info="Dinheiro que já está na gaveta antes da primeira venda. Não é venda. No fechamento, o sistema soma esse valor às entradas e tira as sangrias."
          >
            <Input id="opening-amount" name="openingAmount" inputMode="decimal" required placeholder="0,00" />
          </Field>
        </form>
      </Modal>

      <Modal
        open={dialog === 'supply' || dialog === 'withdrawal'}
        title={dialog === 'withdrawal' ? 'Sangria' : 'Suprimento'}
        description={
          dialog === 'withdrawal'
            ? 'Tire dinheiro da gaveta. A sangria não pode passar do que o sistema entende que está no caixa.'
            : 'Coloque dinheiro na gaveta, por exemplo troco trazido do banco.'
        }
        onClose={() => setDialog(null)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setDialog(null)} disabled={busy}>
              Cancelar
            </Button>
            <Button type="submit" form="cash-move" disabled={busy || !open}>
              {busy ? 'Salvando...' : 'Registrar'}
            </Button>
          </>
        }
      >
        <form
          id="cash-move"
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (!open || (dialog !== 'supply' && dialog !== 'withdrawal')) return;
            const form = new FormData(event.currentTarget);
            const kind = dialog === 'withdrawal' ? 'WITHDRAWAL' : 'SUPPLY';
            void run(
              () =>
                apiFetch(`cash/sessions/${open.id}/movements`, {
                  method: 'POST',
                  body: JSON.stringify({
                    kind,
                    amount: amountOf(form, 'amount'),
                    reason: String(form.get('reason') ?? ''),
                  }),
                }),
              'Não foi possível registrar o movimento.',
            );
          }}
        >
          <Field
            id="movement-amount"
            label="Valor"
            info="Quanto entrou ou saiu da gaveta neste momento. Não é o total do dia."
          >
            <Input id="movement-amount" name="amount" inputMode="decimal" required placeholder="0,00" />
          </Field>
          <Field
            id="movement-reason"
            label="Motivo"
            info="Uma frase curta para achar esse movimento depois. Exemplo: troco do banco, ou pagamento de motoboy."
          >
            <Input id="movement-reason" name="reason" required />
          </Field>
        </form>
      </Modal>

      <Modal
        open={dialog === 'close'}
        title="Fechar turno"
        description="Conte só o dinheiro. PIX e cartão não entram nessa conta. O sistema compara o contado com o esperado e grava a diferença."
        onClose={() => setDialog(null)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setDialog(null)} disabled={busy}>
              Voltar
            </Button>
            <Button type="submit" form="cash-close" disabled={busy || !open}>
              {busy ? 'Fechando...' : 'Fechar turno'}
            </Button>
          </>
        }
      >
        <form
          id="cash-close"
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (!open) return;
            const form = new FormData(event.currentTarget);
            void run(
              () =>
                apiFetch(`cash/sessions/${open.id}/close`, {
                  method: 'POST',
                  body: JSON.stringify({ countedCash: amountOf(form, 'countedCash') }),
                }),
              'Não foi possível fechar o turno.',
            );
          }}
        >
          <Field
            id="counted-cash"
            label="Dinheiro contado"
            info="O que você contou na gaveta agora. O esperado é calculado no fechamento: fundo, mais suprimentos, mais dinheiro das vendas, menos sangrias e menos troco."
          >
            <Input id="counted-cash" name="countedCash" inputMode="decimal" required placeholder="0,00" />
          </Field>
        </form>
      </Modal>
    </div>
  );
}

function Summary({ label, value, detail }: { label: string; value: string; detail: string }): React.ReactNode {
  return (
    <Card className="p-4">
      <p className="text-xs font-medium text-muted">{label}</p>
      <p className="mt-1 text-lg font-semibold">{value}</p>
      <p className="mt-1 text-xs text-muted">{detail}</p>
    </Card>
  );
}

function Fact({ label, value }: { label: string; value: string }): React.ReactNode {
  return (
    <div className="rounded-lg bg-surface-subtle px-3 py-2">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="font-medium">{value}</dd>
    </div>
  );
}

function registerName(registers: Array<{ id: string; name: string }>, id: string): string {
  return registers.find((register) => register.id === id)?.name ?? 'Terminal';
}

function money(value: string | null, empty = 'Não informado'): string {
  if (value == null || value === '') return empty;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? formatCurrency(parsed) : value;
}

function difference(value: string | null): string {
  if (value == null || value === '') return '—';
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed === 0) return money(value);
  return parsed > 0 ? `+${formatCurrency(parsed)}` : formatCurrency(parsed);
}
