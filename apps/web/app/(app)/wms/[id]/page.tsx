'use client';

import { IconArrowLeft, IconBarcode, IconCircleCheck, IconClipboardCheck, IconPackage, IconTruck, IconCircleX } from '@tabler/icons-react';
import Link from 'next/link';
import { use, useCallback, useState } from 'react';

import { CodeCapture } from '@/components/catalog/code-capture';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/fields';
import { ErrorState, InlineAlert, LoadingState } from '@/components/ui/feedback';
import { Badge, Card, PageHeader } from '@/components/ui/page';
import { usePermission } from '@/lib/access';
import { ApiError, apiFetch } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { useResource } from '@/lib/use-resource';

function getWmsErrorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) {
    return error instanceof Error ? error.message : 'Erro inesperado';
  }

  const errorMessages: Record<string, string> = {
    SCAN_MISMATCH: 'Código bipado não corresponde ao SKU/EAN do produto',
    NOTHING_PICKED: 'Separe ao menos 1 item antes de concluir',
    NOTHING_CHECKED: 'Confira todos os itens antes de concluir conferência ou expedir',
    CONFERENCE_SHORTAGE: 'Falta na conferência: quantidade conferida é menor que a separada',
    CONFERENCE_EXCESS: 'Excesso na conferência: quantidade conferida é maior que a separada',
    EXCESSIVE_QUANTITY: 'Quantidade excede o limite permitido',
  };

  if (error.code && errorMessages[error.code]) {
    return errorMessages[error.code];
  }

  return error.message || 'Erro ao executar operação';
}

type PickingTaskItem = {
  id: string;
  productId: string;
  productName: string;
  sku: string | null;
  ean: string | null;
  locationCode: string | null;
  lotCode?: string | null;
  expiresOn?: string | null;
  requestedQuantity: number;
  pickedQuantity: number;
  checkedQuantity: number;
};

function matchTaskItem(
  items: PickingTaskItem[],
  code: string,
  mode: 'pick' | 'check',
): { item: PickingTaskItem; scannedCode: string } | { error: string } | null {
  const trimmed = code.trim();
  const open = items.filter((item) =>
    mode === 'pick'
      ? item.pickedQuantity < item.requestedQuantity
      : item.checkedQuantity < item.pickedQuantity,
  );
  const pool = open.length > 0 ? open : items;
  const byCode = pool.find((item) => item.sku === trimmed || item.ean === trimmed);
  if (byCode) return { item: byCode, scannedCode: trimmed };
  const atLocation = pool.filter((item) => item.locationCode === trimmed);
  if (atLocation.length > 1) {
    return { error: 'Esse endereço tem mais de um item. Bipe o SKU.' };
  }
  const located = atLocation[0];
  if (located?.sku) return { item: located, scannedCode: located.sku };
  return null;
}

type PickingTask = {
  id: string;
  number: string;
  salesOrderId: string;
  warehouseName: string;
  status: string;
  assignedToName: string | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  checkedAt: string | null;
  notes: string | null;
  items: PickingTaskItem[];
};

type SalesOrder = {
  status: string;
};

export default function WmsTaskDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}): React.ReactNode {
  const resolvedParams = use(params);
  const executePicking = usePermission('wms.picking.execute');
  const createShipment = usePermission('wms.shipment.create');
  const [actionLoading, setActionLoading] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [scanCode, setScanCode] = useState('');
  const [scanQuantity, setScanQuantity] = useState('1');
  const [checkCode, setCheckCode] = useState('');
  const [checkQuantity, setCheckQuantity] = useState('1');

  const loader = useCallback(async () => {
    const taskResponse = await apiFetch(`wms/picking-tasks/${resolvedParams.id}`);
    const task = taskResponse as PickingTask;
    const orderResponse = await apiFetch(`sales/orders/${task.salesOrderId}`).catch(() => null);
    
    return {
      task,
      order: orderResponse as SalesOrder | null,
    };
  }, [resolvedParams.id]);

  const { data, error, loading, reload } = useResource(loader, `wms/picking-tasks/${resolvedParams.id}`);

  const handleScan = useCallback(
    async (productId: string, code: string, quantity: number) => {
      setActionLoading(true);
      setActionError(null);
      try {
        await apiFetch(`wms/picking-tasks/${resolvedParams.id}/scan`, {
          method: 'POST',
          body: JSON.stringify({
            productId,
            scannedCode: code,
            quantity,
          }),
        });
        setScanCode('');
        setScanQuantity('1');
        await reload();
      } catch (err) {
        setActionError(getWmsErrorMessage(err));
      } finally {
        setActionLoading(false);
      }
    },
    [resolvedParams.id, reload],
  );

  const handleCheck = useCallback(
    async (productId: string, code: string, quantity: number) => {
      setActionLoading(true);
      setActionError(null);
      try {
        await apiFetch(`wms/picking-tasks/${resolvedParams.id}/scan-check`, {
          method: 'POST',
          body: JSON.stringify({
            productId,
            scannedCode: code,
            quantity,
          }),
        });
        setCheckCode('');
        setCheckQuantity('1');
        await reload();
      } catch (err) {
        setActionError(getWmsErrorMessage(err));
      } finally {
        setActionLoading(false);
      }
    },
    [resolvedParams.id, reload],
  );

  const handleManualScan = useCallback(async (code?: string) => {
    const value = (typeof code === 'string' ? code : scanCode).trim();
    if (!data || !value) {
      setActionError('Digite um código para bipar');
      return;
    }

    const qty = Number(scanQuantity);
    if (isNaN(qty) || qty <= 0) {
      setActionError('Quantidade inválida');
      return;
    }

    const matched = matchTaskItem(data.task.items, value, 'pick');
    if (!matched || 'error' in matched) {
      setActionError(matched && 'error' in matched ? matched.error : 'Código não encontrado nos itens da tarefa');
      return;
    }

    await handleScan(matched.item.productId, matched.scannedCode, qty);
  }, [data, scanCode, scanQuantity, handleScan]);

  const handleManualCheck = useCallback(async (code?: string) => {
    const value = (typeof code === 'string' ? code : checkCode).trim();
    if (!data || !value) {
      setActionError('Digite um código para conferir');
      return;
    }

    const qty = Number(checkQuantity);
    if (isNaN(qty) || qty <= 0) {
      setActionError('Quantidade inválida');
      return;
    }

    const matched = matchTaskItem(data.task.items, value, 'check');
    if (!matched || 'error' in matched) {
      setActionError(matched && 'error' in matched ? matched.error : 'Código não encontrado nos itens da tarefa');
      return;
    }

    await handleCheck(matched.item.productId, matched.scannedCode, qty);
  }, [data, checkCode, checkQuantity, handleCheck]);

  const handlePickRemaining = useCallback(async () => {
    if (!data) return;

    setActionLoading(true);
    setActionError(null);
    try {
      for (const item of data.task.items) {
        const remaining = item.requestedQuantity - item.pickedQuantity;
        if (remaining > 0 && item.sku) {
          await apiFetch(`wms/picking-tasks/${resolvedParams.id}/scan`, {
            method: 'POST',
            body: JSON.stringify({
              productId: item.productId,
              scannedCode: item.sku,
              quantity: remaining,
            }),
          });
        }
      }
      await reload();
    } catch (err) {
      setActionError(getWmsErrorMessage(err));
    } finally {
      setActionLoading(false);
    }
  }, [data, resolvedParams.id, reload]);

  const handleCheckAll = useCallback(async () => {
    if (!data) return;

    setActionLoading(true);
    setActionError(null);
    try {
      for (const item of data.task.items) {
        const remaining = item.pickedQuantity - item.checkedQuantity;
        if (remaining > 0 && item.sku) {
          await apiFetch(`wms/picking-tasks/${resolvedParams.id}/scan-check`, {
            method: 'POST',
            body: JSON.stringify({
              productId: item.productId,
              scannedCode: item.sku,
              quantity: remaining,
            }),
          });
        }
      }
      await reload();
    } catch (err) {
      setActionError(getWmsErrorMessage(err));
    } finally {
      setActionLoading(false);
    }
  }, [data, resolvedParams.id, reload]);

  const handleAction = useCallback(
    async (action: 'start' | 'complete' | 'complete-check' | 'ship') => {
      setActionLoading(true);
      setActionError(null);
      try {
        if (action === 'start') {
          await apiFetch(`wms/picking-tasks/${resolvedParams.id}/start`, {
            method: 'POST',
            body: JSON.stringify({}),
          });
        } else if (action === 'complete') {
          await apiFetch(`wms/picking-tasks/${resolvedParams.id}/complete`, {
            method: 'POST',
            body: JSON.stringify({}),
          });
        } else if (action === 'complete-check') {
          await apiFetch(`wms/picking-tasks/${resolvedParams.id}/complete-check`, {
            method: 'POST',
            body: JSON.stringify({}),
          });
        } else if (action === 'ship') {
          await apiFetch('wms/shipments', {
            method: 'POST',
            body: JSON.stringify({
              pickingTaskId: resolvedParams.id,
              trackingCode: null,
              carrierName: null,
              idempotencyKey: `ship-${resolvedParams.id}-${Date.now()}`,
            }),
          });
        }
        await reload();
      } catch (err) {
        setActionError(getWmsErrorMessage(err));
      } finally {
        setActionLoading(false);
      }
    },
    [resolvedParams.id, reload],
  );

  if (loading) return <LoadingState />;
  if (error) return <ErrorState message={error} />;
  if (!data) return <ErrorState message="Tarefa não encontrada" />;

  const { task, order } = data;
  const isShipped = order?.status === 'SHIPPED';

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Tarefa ${task.number}`}
        description={`Depósito: ${task.warehouseName}`}
        actions={
          <Link
            href="/wms"
            className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border px-4 py-2 text-sm font-semibold hover:bg-muted/40"
          >
            <IconArrowLeft className="size-4" />
            Voltar
          </Link>
        }
      />

      {actionError && <InlineAlert tone="danger">{actionError}</InlineAlert>}

      {isShipped && (
        <Card>
          <div className="p-4 sm:p-5">
            <div className="flex items-center gap-3">
              <div className="flex size-10 items-center justify-center rounded-lg bg-success-soft text-success">
                <IconTruck className="size-5" />
              </div>
              <div className="flex-1">
                <div className="font-semibold">Pedido Expedido</div>
                <div className="text-sm text-muted">A ordem de venda foi expedida com sucesso</div>
              </div>
            </div>
          </div>
        </Card>
      )}

      <Card>
        <div className="border-b p-4 sm:p-5">
          <h2 className="text-lg font-semibold">Informações da Tarefa</h2>
        </div>
        <div className="grid gap-4 p-4 sm:grid-cols-2 sm:p-5">
          <div>
            <div className="text-sm text-muted">Status</div>
            <Badge tone={getBadgeTone(task.status)}>
              {translateStatus(task.status)}
            </Badge>
          </div>
          <div>
            <div className="text-sm text-muted">Responsável</div>
            <div className="mt-1 font-medium">{task.assignedToName ?? 'Não atribuído'}</div>
          </div>
          <div>
            <div className="text-sm text-muted">Criada em</div>
            <div className="mt-1 font-medium">{formatDate(task.createdAt)}</div>
          </div>
          {task.startedAt && (
            <div>
              <div className="text-sm text-muted">Iniciada em</div>
              <div className="mt-1 font-medium">{formatDate(task.startedAt)}</div>
            </div>
          )}
          {task.completedAt && (
            <div>
              <div className="text-sm text-muted">Separação concluída em</div>
              <div className="mt-1 font-medium">{formatDate(task.completedAt)}</div>
            </div>
          )}
          {task.checkedAt && (
            <div>
              <div className="text-sm text-muted">Conferência concluída em</div>
              <div className="mt-1 font-medium">{formatDate(task.checkedAt)}</div>
            </div>
          )}
        </div>
      </Card>

      <Card>
        <div className="border-b p-4 sm:p-5">
          <h2 className="text-lg font-semibold">Itens para Separação</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="border-b bg-muted/40">
              <tr className="text-left text-sm font-medium text-muted">
                <th className="px-4 py-3 sm:px-5">Endereço</th>
                <th className="px-4 py-3 sm:px-5">Lote</th>
                <th className="px-4 py-3 sm:px-5">Validade</th>
                <th className="px-4 py-3 sm:px-5">Produto</th>
                <th className="px-4 py-3 sm:px-5">SKU</th>
                <th className="px-4 py-3 sm:px-5">Solicitada</th>
                <th className="px-4 py-3 sm:px-5">Separada</th>
                {(task.status === 'COMPLETED' || task.status === 'CHECKED') && (
                  <th className="px-4 py-3 sm:px-5">Conferida</th>
                )}
                <th className="px-4 py-3 sm:px-5">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {task.items.map((item) => (
                <tr key={item.id}>
                  <td className="px-4 py-3 font-medium sm:px-5">{item.locationCode ?? 'Sem endereço'}</td>
                  <td className="px-4 py-3 sm:px-5">{item.lotCode || '—'}</td>
                  <td className="px-4 py-3 sm:px-5">{item.expiresOn ?? '—'}</td>
                  <td className="px-4 py-3 sm:px-5">
                    <div className="font-medium">{item.productName}</div>
                    {item.ean && (
                      <div className="text-sm text-muted">EAN: {item.ean}</div>
                    )}
                  </td>
                  <td className="px-4 py-3 sm:px-5">{item.sku ?? '-'}</td>
                  <td className="px-4 py-3 sm:px-5">{item.requestedQuantity}</td>
                  <td className="px-4 py-3 sm:px-5">{item.pickedQuantity}</td>
                  {(task.status === 'COMPLETED' || task.status === 'CHECKED') && (
                    <td className="px-4 py-3 sm:px-5">{item.checkedQuantity ?? 0}</td>
                  )}
                  <td className="px-4 py-3 sm:px-5">
                    {task.status === 'CHECKED' && item.checkedQuantity >= item.pickedQuantity ? (
                      <IconCircleCheck className="size-5 text-success" />
                    ) : task.status === 'COMPLETED' && item.checkedQuantity > 0 ? (
                      <IconClipboardCheck className="size-5 text-warning" />
                    ) : item.pickedQuantity >= item.requestedQuantity ? (
                      <IconCircleCheck className="size-5 text-success" />
                    ) : item.pickedQuantity > 0 ? (
                      <IconPackage className="size-5 text-warning" />
                    ) : (
                      <IconCircleX className="size-5 text-muted" />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {task.status === 'IN_PROGRESS' && executePicking.allowed && (
        <Card>
          <div className="border-b p-4 sm:p-5">
            <h2 className="text-lg font-semibold">Bipagem (Separação)</h2>
          </div>
          <div className="space-y-4 p-4 sm:p-5">
            <div className="grid items-end gap-4 sm:grid-cols-2">
              <Field id="scanCode" label="Código (SKU, EAN ou endereço)">
                <Input
                  id="scanCode"
                  type="text"
                  value={scanCode}
                  onChange={(e) => setScanCode(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleManualScan();
                    }
                  }}
                  placeholder="Digite ou escaneie o código"
                  disabled={actionLoading}
                />
                <div className="mt-2">
                  <CodeCapture
                    onCode={(code) => {
                      setScanCode(code);
                      void handleManualScan(code);
                    }}
                  />
                </div>
              </Field>
              <Field id="scanQuantity" label="Quantidade">
                <Input
                  id="scanQuantity"
                  className="tabular-nums"
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={scanQuantity}
                  onChange={(e) => setScanQuantity(e.target.value)}
                  disabled={actionLoading}
                />
              </Field>
            </div>
            <div className="flex flex-wrap gap-3">
              <Button onClick={() => void handleManualScan()} disabled={actionLoading || !scanCode.trim()}>
                <IconBarcode className="size-4" />
                Bipar Item
              </Button>
              <Button
                variant="secondary"
                onClick={handlePickRemaining}
                disabled={actionLoading}
              >
                <IconPackage className="size-4" />
                Separar Restante
              </Button>
            </div>
          </div>
        </Card>
      )}

      {task.status === 'COMPLETED' && executePicking.allowed && (
        <Card>
          <div className="border-b p-4 sm:p-5">
            <div className="flex items-center gap-3">
              <IconClipboardCheck className="size-5" />
              <h2 className="text-lg font-semibold">Conferência (Packing Check)</h2>
            </div>
            <p className="mt-1 text-sm text-muted">
              Confira os itens separados bipando novamente os códigos
            </p>
          </div>
          <div className="space-y-4 p-4 sm:p-5">
            <div className="grid items-end gap-4 sm:grid-cols-2">
              <Field id="checkCode" label="Código (SKU, EAN ou endereço)">
                <Input
                  id="checkCode"
                  type="text"
                  value={checkCode}
                  onChange={(e) => setCheckCode(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleManualCheck();
                    }
                  }}
                  placeholder="Digite ou escaneie para conferir"
                  disabled={actionLoading}
                />
                <div className="mt-2">
                  <CodeCapture
                    onCode={(code) => {
                      setCheckCode(code);
                      void handleManualCheck(code);
                    }}
                  />
                </div>
              </Field>
              <Field id="checkQuantity" label="Quantidade">
                <Input
                  id="checkQuantity"
                  className="tabular-nums"
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={checkQuantity}
                  onChange={(e) => setCheckQuantity(e.target.value)}
                  disabled={actionLoading}
                />
              </Field>
            </div>
            <div className="flex flex-wrap gap-3">
              <Button onClick={() => void handleManualCheck()} disabled={actionLoading || !checkCode.trim()}>
                <IconClipboardCheck className="size-4" />
                Conferir Item
              </Button>
              <Button
                variant="secondary"
                onClick={handleCheckAll}
                disabled={actionLoading}
              >
                <IconCircleCheck className="size-4" />
                Conferir Todos
              </Button>
            </div>
          </div>
        </Card>
      )}

      <Card>
        <div className="p-4 sm:p-5">
          <h2 className="mb-4 text-lg font-semibold">Ações</h2>
          <div className="flex flex-wrap gap-3">
            {task.status === 'PENDING' && executePicking.allowed && (
              <Button onClick={() => handleAction('start')} disabled={actionLoading}>
                <IconPackage className="size-4" />
                Iniciar Separação
              </Button>
            )}
            {task.status === 'IN_PROGRESS' && executePicking.allowed && (
              <Button onClick={() => handleAction('complete')} disabled={actionLoading}>
                <IconCircleCheck className="size-4" />
                Concluir Separação
              </Button>
            )}
            {task.status === 'COMPLETED' && executePicking.allowed && (
              <Button onClick={() => handleAction('complete-check')} disabled={actionLoading}>
                <IconClipboardCheck className="size-4" />
                Concluir Conferência
              </Button>
            )}
            {task.status === 'CHECKED' && !isShipped && createShipment.allowed && (
              <Button onClick={() => handleAction('ship')} disabled={actionLoading}>
                <IconTruck className="size-4" />
                Criar Expedição
              </Button>
            )}
          </div>
        </div>
      </Card>
    </div>
  );
}

function translateStatus(status: string): string {
  const map: Record<string, string> = {
    PENDING: 'Pendente',
    IN_PROGRESS: 'Em andamento',
    COMPLETED: 'Concluída',
    CHECKED: 'Conferida',
    CANCELED: 'Cancelada',
  };
  return map[status] ?? status;
}

function getBadgeTone(status: string): 'warning' | 'success' | 'neutral' | 'danger' {
  const map: Record<string, 'warning' | 'success' | 'neutral' | 'danger'> = {
    PENDING: 'warning',
    IN_PROGRESS: 'neutral',
    COMPLETED: 'warning',
    CHECKED: 'success',
    CANCELED: 'danger',
  };
  return map[status] ?? 'neutral';
}
