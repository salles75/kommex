'use client';

import { ArrowLeft, Barcode, CheckCircle, ClipboardCheck, Package, Truck, XCircle } from 'lucide-react';
import Link from 'next/link';
import { use, useCallback, useState } from 'react';

import { Button } from '@/components/ui/button';
import { ErrorState, InlineAlert, LoadingState } from '@/components/ui/feedback';
import { Badge, Card, PageHeader } from '@/components/ui/page';
import { apiFetch } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { useResource } from '@/lib/use-resource';

type PickingTaskItem = {
  id: string;
  productId: string;
  productName: string;
  sku: string | null;
  ean: string | null;
  requestedQuantity: number;
  pickedQuantity: number;
  checkedQuantity: number;
};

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

  const { data, error, loading, reload } = useResource(loader);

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
        const message = err instanceof Error ? err.message : 'Erro ao escanear item';
        setActionError(
          message.includes('SCAN_MISMATCH')
            ? 'Código bipado não corresponde ao SKU/EAN do produto'
            : message,
        );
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
        const message = err instanceof Error ? err.message : 'Erro ao conferir item';
        setActionError(
          message.includes('SCAN_MISMATCH')
            ? 'Código não corresponde ao SKU/EAN do produto'
            : message.includes('CONFERENCE_SHORTAGE')
            ? 'Falta detectada: quantidade conferida menor que separada'
            : message.includes('EXCESSIVE_QUANTITY')
            ? 'Quantidade conferida excede 110% da quantidade separada'
            : message,
        );
      } finally {
        setActionLoading(false);
      }
    },
    [resolvedParams.id, reload],
  );

  const handleManualScan = useCallback(async () => {
    if (!data || !scanCode.trim()) {
      setActionError('Digite um código para bipar');
      return;
    }

    const qty = Number(scanQuantity);
    if (isNaN(qty) || qty <= 0) {
      setActionError('Quantidade inválida');
      return;
    }

    const matchedItem = data.task.items.find(
      (item) => item.sku === scanCode.trim() || item.ean === scanCode.trim(),
    );

    if (!matchedItem) {
      setActionError('Código não encontrado nos itens da tarefa');
      return;
    }

    await handleScan(matchedItem.productId, scanCode.trim(), qty);
  }, [data, scanCode, scanQuantity, handleScan]);

  const handleManualCheck = useCallback(async () => {
    if (!data || !checkCode.trim()) {
      setActionError('Digite um código para conferir');
      return;
    }

    const qty = Number(checkQuantity);
    if (isNaN(qty) || qty <= 0) {
      setActionError('Quantidade inválida');
      return;
    }

    const matchedItem = data.task.items.find(
      (item) => item.sku === checkCode.trim() || item.ean === checkCode.trim(),
    );

    if (!matchedItem) {
      setActionError('Código não encontrado nos itens da tarefa');
      return;
    }

    await handleCheck(matchedItem.productId, checkCode.trim(), qty);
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
      setActionError(err instanceof Error ? err.message : 'Erro ao separar restante');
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
      setActionError(err instanceof Error ? err.message : 'Erro ao conferir todos');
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
        const message = err instanceof Error ? err.message : 'Erro ao executar ação';
        setActionError(
          message.includes('NOTHING_PICKED')
            ? 'Separe ao menos 1 item antes de concluir'
            : message.includes('NOTHING_CHECKED')
            ? 'Confira todos os itens antes de concluir conferência ou expedir'
            : message.includes('CONFERENCE_SHORTAGE')
            ? 'Falta detectada na conferência: verifique as quantidades'
            : message,
        );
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
            <ArrowLeft className="size-4" />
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
                <Truck className="size-5" />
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
                    <td className="px-4 py-3 sm:px-5">{item.checkedQuantity}</td>
                  )}
                  <td className="px-4 py-3 sm:px-5">
                    {task.status === 'CHECKED' && item.checkedQuantity >= item.pickedQuantity ? (
                      <CheckCircle className="size-5 text-success" />
                    ) : task.status === 'COMPLETED' && item.checkedQuantity > 0 ? (
                      <ClipboardCheck className="size-5 text-warning" />
                    ) : item.pickedQuantity >= item.requestedQuantity ? (
                      <CheckCircle className="size-5 text-success" />
                    ) : item.pickedQuantity > 0 ? (
                      <Package className="size-5 text-warning" />
                    ) : (
                      <XCircle className="size-5 text-muted" />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {task.status === 'IN_PROGRESS' && (
        <Card>
          <div className="border-b p-4 sm:p-5">
            <h2 className="text-lg font-semibold">Bipagem (Separação)</h2>
          </div>
          <div className="space-y-4 p-4 sm:p-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="scanCode" className="mb-2 block text-sm font-medium">
                  Código (SKU ou EAN)
                </label>
                <input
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
                  className="w-full rounded-lg border px-3 py-2 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-50"
                />
              </div>
              <div>
                <label htmlFor="scanQuantity" className="mb-2 block text-sm font-medium">
                  Quantidade
                </label>
                <input
                  id="scanQuantity"
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={scanQuantity}
                  onChange={(e) => setScanQuantity(e.target.value)}
                  disabled={actionLoading}
                  className="w-full rounded-lg border px-3 py-2 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-50"
                />
              </div>
            </div>
            <div className="flex flex-wrap gap-3">
              <Button onClick={handleManualScan} disabled={actionLoading || !scanCode.trim()}>
                <Barcode className="size-4" />
                Bipar Item
              </Button>
              <Button
                variant="secondary"
                onClick={handlePickRemaining}
                disabled={actionLoading}
              >
                <Package className="size-4" />
                Separar Restante
              </Button>
            </div>
          </div>
        </Card>
      )}

      {task.status === 'COMPLETED' && (
        <Card>
          <div className="border-b p-4 sm:p-5">
            <div className="flex items-center gap-3">
              <ClipboardCheck className="size-5" />
              <h2 className="text-lg font-semibold">Conferência (Packing Check)</h2>
            </div>
            <p className="mt-1 text-sm text-muted">
              Confira os itens separados bipando novamente os códigos
            </p>
          </div>
          <div className="space-y-4 p-4 sm:p-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="checkCode" className="mb-2 block text-sm font-medium">
                  Código (SKU ou EAN)
                </label>
                <input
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
                  className="w-full rounded-lg border px-3 py-2 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-50"
                />
              </div>
              <div>
                <label htmlFor="checkQuantity" className="mb-2 block text-sm font-medium">
                  Quantidade
                </label>
                <input
                  id="checkQuantity"
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={checkQuantity}
                  onChange={(e) => setCheckQuantity(e.target.value)}
                  disabled={actionLoading}
                  className="w-full rounded-lg border px-3 py-2 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-50"
                />
              </div>
            </div>
            <div className="flex flex-wrap gap-3">
              <Button onClick={handleManualCheck} disabled={actionLoading || !checkCode.trim()}>
                <ClipboardCheck className="size-4" />
                Conferir Item
              </Button>
              <Button
                variant="secondary"
                onClick={handleCheckAll}
                disabled={actionLoading}
              >
                <CheckCircle className="size-4" />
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
            {task.status === 'PENDING' && (
              <Button onClick={() => handleAction('start')} disabled={actionLoading}>
                <Package className="size-4" />
                Iniciar Separação
              </Button>
            )}
            {task.status === 'IN_PROGRESS' && (
              <Button onClick={() => handleAction('complete')} disabled={actionLoading}>
                <CheckCircle className="size-4" />
                Concluir Separação
              </Button>
            )}
            {task.status === 'COMPLETED' && (
              <Button onClick={() => handleAction('complete-check')} disabled={actionLoading}>
                <ClipboardCheck className="size-4" />
                Concluir Conferência
              </Button>
            )}
            {task.status === 'CHECKED' && !isShipped && (
              <Button onClick={() => handleAction('ship')} disabled={actionLoading}>
                <Truck className="size-4" />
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
