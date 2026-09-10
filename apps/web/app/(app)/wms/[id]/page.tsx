'use client';

import { ArrowLeft, CheckCircle, Package, Truck, XCircle } from 'lucide-react';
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
  requestedQuantity: number;
  pickedQuantity: number;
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
  notes: string | null;
  items: PickingTaskItem[];
};

type Shipment = {
  id: string;
  number: string;
  shippedAt: string;
  trackingCode: string | null;
  carrierName: string | null;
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

  const loader = useCallback(async () => {
    const [taskResponse, shipmentsResponse, orderResponse] = await Promise.all([
      apiFetch(`wms/picking-tasks/${resolvedParams.id}`),
      apiFetch(`wms/shipments?pickingTaskId=${resolvedParams.id}`).catch(() => []),
      apiFetch(`wms/picking-tasks/${resolvedParams.id}`).then(async (task: any) => {
        return apiFetch(`sales/orders/${task.salesOrderId}`);
      }).catch(() => null),
    ]);
    
    return {
      task: taskResponse as PickingTask,
      shipments: (Array.isArray(shipmentsResponse) ? shipmentsResponse : []) as Shipment[],
      order: orderResponse as SalesOrder | null,
    };
  }, [resolvedParams.id]);

  const { data, error, loading, reload } = useResource(loader);

  const handleAction = useCallback(
    async (action: 'start' | 'complete' | 'ship') => {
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
        setActionError(err instanceof Error ? err.message : 'Erro ao executar ação');
      } finally {
        setActionLoading(false);
      }
    },
    [resolvedParams.id, reload],
  );

  if (loading) return <LoadingState />;
  if (error) return <ErrorState message={error} />;
  if (!data) return <ErrorState message="Tarefa não encontrada" />;

  const { task, shipments, order } = data;
  const hasShipment = shipments.length > 0 || order?.status === 'SHIPPED';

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

      {hasShipment && shipments[0] && (
        <Card>
          <div className="p-4 sm:p-5">
            <div className="flex items-center gap-3">
              <div className="flex size-10 items-center justify-center rounded-lg bg-success-soft text-success">
                <Truck className="size-5" />
              </div>
              <div className="flex-1">
                <div className="font-semibold">Expedição {shipments[0].number}</div>
                <div className="text-sm text-muted">
                  {shipments[0].trackingCode ? `Rastreio: ${shipments[0].trackingCode}` : 'Expedida'} em {formatDate(shipments[0].shippedAt)}
                </div>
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
              <div className="text-sm text-muted">Concluída em</div>
              <div className="mt-1 font-medium">{formatDate(task.completedAt)}</div>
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
                <th className="px-4 py-3 sm:px-5">Qtd. Solicitada</th>
                <th className="px-4 py-3 sm:px-5">Qtd. Separada</th>
                <th className="px-4 py-3 sm:px-5">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {task.items.map((item) => (
                <tr key={item.id}>
                  <td className="px-4 py-3 sm:px-5">
                    <div className="font-medium">{item.productName}</div>
                  </td>
                  <td className="px-4 py-3 sm:px-5">{item.sku ?? '-'}</td>
                  <td className="px-4 py-3 sm:px-5">{item.requestedQuantity}</td>
                  <td className="px-4 py-3 sm:px-5">{item.pickedQuantity}</td>
                  <td className="px-4 py-3 sm:px-5">
                    {item.pickedQuantity >= item.requestedQuantity ? (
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
            {task.status === 'COMPLETED' && !hasShipment && (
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
    CANCELED: 'Cancelada',
  };
  return map[status] ?? status;
}

function getBadgeTone(status: string): 'warning' | 'success' | 'neutral' | 'danger' {
  const map: Record<string, 'warning' | 'success' | 'neutral' | 'danger'> = {
    PENDING: 'warning',
    IN_PROGRESS: 'neutral',
    COMPLETED: 'success',
    CANCELED: 'danger',
  };
  return map[status] ?? 'neutral';
}
