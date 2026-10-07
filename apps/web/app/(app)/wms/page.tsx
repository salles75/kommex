'use client';

import { IconClock, IconEye, IconPackage } from '@tabler/icons-react';
import Link from 'next/link';
import { useCallback } from 'react';

import { EmptyState, ErrorState, LoadingState } from '@/components/ui/feedback';
import { Badge, Card, PageHeader, StickyPageLayout } from '@/components/ui/page';
import { loadPickingTasks, wmsResource, type PickingTask } from '@/lib/screen-data';
import { formatDate } from '@/lib/format';
import { useResource } from '@/lib/use-resource';

export default function WmsPage(): React.ReactNode {
  const loader = useCallback(() => loadPickingTasks(), []);
  const { data, error, loading } = useResource(loader, wmsResource);

  if (loading) return <LoadingState />;
  if (error) return <ErrorState message={error} />;

  const tasks = data ?? [];
  const pending = tasks.filter((t) => t.status === 'PENDING').length;
  const inProgress = tasks.filter((t) => t.status === 'IN_PROGRESS').length;

  return (
    <StickyPageLayout
      header={
        <PageHeader
          title="WMS - Separação"
        />
      }
    >
      <>
        {tasks.length > 0 && (
          <div className="mb-3 grid gap-3 sm:grid-cols-3">
            <MetricCard label="Total de tarefas" value={String(tasks.length)} icon={IconPackage} />
            <MetricCard
              label="Pendentes"
              value={String(pending)}
              icon={IconClock}
              attention={pending > 0}
            />
            <MetricCard label="Em andamento" value={String(inProgress)} icon={IconPackage} />
          </div>
        )}
        <Card>
          {tasks.length === 0 ? (
            <EmptyState
              title="Nenhuma tarefa de picking"
              message="As tarefas de picking são criadas automaticamente quando pedidos são confirmados."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full">
              <thead className="sticky top-0 z-10 border-b bg-surface-subtle">
                <tr className="text-left text-xs uppercase tracking-wide text-muted">
                  <th className="px-3 py-2 font-semibold sm:px-4">Número</th>
                  <th className="px-3 py-2 font-semibold sm:px-4">Depósito</th>
                  <th className="px-3 py-2 font-semibold sm:px-4">Status</th>
                  <th className="px-3 py-2 font-semibold sm:px-4">Responsável</th>
                  <th className="px-3 py-2 font-semibold sm:px-4">Data</th>
                  <th className="px-3 py-2 font-semibold sm:px-4"></th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {tasks.map((task) => (
                  <tr key={task.id} className="hover:bg-surface-subtle">
                    <td className="px-3 py-2 sm:px-4">
                      <div className="font-medium">{task.number}</div>
                    </td>
                    <td className="px-3 py-2 sm:px-4">{task.warehouseName}</td>
                    <td className="px-3 py-2 sm:px-4">
                      <Badge tone={getBadgeTone(task.status)}>{translateStatus(task.status)}</Badge>
                    </td>
                    <td className="px-3 py-2 sm:px-4">{task.assignedToName ?? '-'}</td>
                    <td className="px-3 py-2 sm:px-4">{formatDate(task.createdAt)}</td>
                    <td className="px-3 py-2 sm:px-4">
                      <Link
                        href={`/wms/${task.id}`}
                        className="inline-flex items-center gap-2 text-sm font-medium text-primary hover:underline"
                      >
                        <IconEye className="size-4" />
                        Ver
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      </>
    </StickyPageLayout>
  );
}

function MetricCard({
  label,
  value,
  icon: Icon,
  attention,
}: {
  label: string;
  value: string;
  icon: React.ComponentType<{ className?: string }>;
  attention?: boolean;
}): React.ReactNode {
  return (
    <Card>
      <div className="flex items-center gap-3 p-4">
        <div
          className={`flex size-10 items-center justify-center rounded-lg ${
            attention ? 'bg-warning/10 text-warning' : 'bg-muted/40 text-muted'
          }`}
        >
          <Icon className="size-5" />
        </div>
        <div className="flex-1">
          <div className="text-xs text-muted">{label}</div>
          <div className="mt-0.5 text-2xl font-semibold">{value}</div>
        </div>
      </div>
    </Card>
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
