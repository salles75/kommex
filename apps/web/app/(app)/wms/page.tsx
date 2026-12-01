'use client';

import { IconClock, IconEye, IconPackage } from '@tabler/icons-react';
import Link from 'next/link';
import { useCallback } from 'react';

import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, InlineAlert, LoadingState } from '@/components/ui/feedback';
import { Badge, Card, PageHeader, StickyPageLayout } from '@/components/ui/page';
import {
  loadPickingTasks,
  loadWarehouseOverview,
  wmsResource,
  type WarehouseAlert,
} from '@/lib/screen-data';
import { formatCalendarDate, formatDate } from '@/lib/format';
import { useResource } from '@/lib/use-resource';
import { pendingOnOtherComputers, syncLabel, useSyncStatus } from '@/lib/sync-status';

export default function WmsPage(): React.ReactNode {
  const loader = useCallback(() => loadPickingTasks(), []);
  const overviewLoader = useCallback(() => loadWarehouseOverview(), []);
  const { data, error, loading, reload } = useResource(loader, wmsResource);
  const overview = useResource(overviewLoader, 'wms/overview');
  const cloud = useSyncStatus(() => {
    void reload();
  });
  const cloudLabel = syncLabel(cloud);

  if (loading) return <LoadingState />;
  if (error) return <ErrorState message={error} onRetry={reload} />;

  const tasks = data ?? [];
  const pending = tasks.filter((t) => t.status === 'PENDING').length;
  const inProgress = tasks.filter((t) => t.status === 'IN_PROGRESS').length;
  const toCheck = tasks.filter((t) => t.status === 'COMPLETED').length;
  const toShip = tasks.filter((t) => t.status === 'CHECKED').length;

  return (
    <StickyPageLayout
      header={
        <PageHeader
          title="WMS"
          description="Retirada e separação dos pedidos confirmados. O saldo segue o endereço, o lote e o que vence primeiro."
          actions={
            <Button asChild>
              <Link href="/wms/recebimento">Receber mercadoria</Link>
            </Button>
          }
        />
      }
    >
      <>
        {cloudLabel ? <InlineAlert tone={cloud?.phase === 'offline' || cloud?.maintenance ? 'danger' : 'neutral'}>{cloudLabel}</InlineAlert> : null}
        <WarehouseBoard
          alerts={overview.data?.alerts ?? []}
          warehouses={overview.data?.kpis.byWarehouse ?? []}
          team={overview.data?.kpis.byAssignee ?? []}
          error={overview.error}
        />
        {tasks.length > 0 && (
          <div className="mb-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <MetricCard
              label="A separar"
              value={String(pending)}
              icon={IconClock}
              attention={pending > 0}
            />
            <MetricCard label="Em separação" value={String(inProgress)} icon={IconPackage} />
            <MetricCard
              label="A conferir"
              value={String(toCheck)}
              icon={IconPackage}
              attention={toCheck > 0}
            />
            <MetricCard
              label="Pronto para embalagem"
              value={String(toShip)}
              icon={IconPackage}
              attention={toShip > 0}
            />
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
                      {pendingOnOtherComputers(task.replicaSyncedAt, Boolean(cloud?.configured)) ? (
                        <div className="text-xs text-muted">Ainda não chegou aos outros caixas.</div>
                      ) : null}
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

function WarehouseBoard({
  alerts,
  warehouses,
  team,
  error,
}: {
  alerts: WarehouseAlert[];
  warehouses: Array<{ warehouseName: string; openTasks: number }>;
  team: Array<{ name: string; openTasks: number }>;
  error: string | null;
}): React.ReactNode {
  if (error) return null;
  return (
    <div className="mb-3 grid gap-3 lg:grid-cols-[minmax(0,1.4fr)_minmax(16rem,0.8fr)]">
      <Card>
        <div className="border-b px-4 py-3 text-sm font-medium">Alertas do armazém</div>
        {alerts.length === 0 ? (
          <p className="px-4 py-4 text-sm text-muted">Nenhum alerta de ruptura, excesso ou validade.</p>
        ) : (
          <ul className="divide-y">
            {alerts.slice(0, 8).map((alert, index) => (
              <li key={`${alert.kind}-${alert.sku}-${index}`} className="px-4 py-3 text-sm">
                <span className="font-medium">{alertLabel(alert.kind)}</span>
                <span className="text-muted">
                  {' '}
                  · {alert.productName} ({alert.sku}) · {alert.warehouseName}
                  {alert.locationCode ? ` · ${alert.locationCode}` : ''}
                  {alert.expiresOn ? ` · ${formatCalendarDate(alert.expiresOn)}` : ''}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card>
        <div className="border-b px-4 py-3 text-sm font-medium">Operação por CD e equipe</div>
        <div className="space-y-3 px-4 py-3 text-sm">
          {warehouses.length === 0 && team.length === 0 ? (
            <p className="text-muted">Nenhuma tarefa aberta.</p>
          ) : null}
          {warehouses.map((warehouse) => (
            <div key={warehouse.warehouseName} className="flex justify-between gap-3">
              <span>{warehouse.warehouseName}</span>
              <span className="tabular-nums text-muted">{warehouse.openTasks}</span>
            </div>
          ))}
          {team.map((person) => (
            <div key={person.name} className="flex justify-between gap-3">
              <span className="text-muted">{person.name}</span>
              <span className="tabular-nums text-muted">{person.openTasks}</span>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

function alertLabel(kind: string): string {
  const labels: Record<string, string> = {
    RUPTURE: 'Ruptura',
    EXCESS: 'Excesso',
    EXPIRING: 'A vencer',
    EXPIRED: 'Vencido',
    UNADDRESSED: 'Sem endereço',
    INCONSISTENT: 'Saldo divergente',
  };
  return labels[kind] ?? kind;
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
    PENDING: 'A separar',
    IN_PROGRESS: 'Em separação',
    COMPLETED: 'A conferir',
    CHECKED: 'Pronto para embalagem',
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
