import Decimal from 'decimal.js';

export type WarehouseAlertKind =
  | 'RUPTURE'
  | 'EXCESS'
  | 'EXPIRING'
  | 'EXPIRED'
  | 'UNADDRESSED'
  | 'INCONSISTENT';

export interface WarehouseAlert {
  kind: WarehouseAlertKind;
  productId: string;
  productName: string;
  sku: string;
  warehouseId: string;
  warehouseName: string;
  locationCode: string | null;
  lotCode: string | null;
  quantity: number;
  expiresOn: string | null;
}

export interface BalanceSnapshot {
  productId: string;
  productName: string;
  sku: string;
  warehouseId: string;
  warehouseName: string;
  quantity: string;
  minimumStock: string | null;
  maximumStock: string | null;
  locationId: string | null;
}

export interface PositionSnapshot {
  productId: string;
  productName: string;
  sku: string;
  warehouseId: string;
  warehouseName: string;
  locationCode: string;
  lotCode: string;
  expiresOn: string | null;
  quantity: string;
}

const EXPIRING_WINDOW_DAYS = 30;

function dayOffset(day: string, days: number): string {
  const [year, month, date] = day.split('-').map(Number);
  const value = new Date(Date.UTC(year!, month! - 1, date!));
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

export function buildWarehouseAlerts(input: {
  balances: BalanceSnapshot[];
  positions: PositionSnapshot[];
  today: string;
}): WarehouseAlert[] {
  const positionTotals = new Map<string, Decimal>();
  for (const position of input.positions) {
    const key = `${position.warehouseId}:${position.productId}`;
    positionTotals.set(key, (positionTotals.get(key) ?? new Decimal(0)).plus(position.quantity));
  }

  const alerts: WarehouseAlert[] = [];
  for (const balance of input.balances) {
    const quantity = new Decimal(balance.quantity);
    const key = `${balance.warehouseId}:${balance.productId}`;
    const addressed = positionTotals.get(key) ?? new Decimal(0);
    const base = {
      productId: balance.productId,
      productName: balance.productName,
      sku: balance.sku,
      warehouseId: balance.warehouseId,
      warehouseName: balance.warehouseName,
      locationCode: null,
      lotCode: null,
      quantity: quantity.toNumber(),
      expiresOn: null,
    };
    if (balance.minimumStock != null && quantity.lessThanOrEqualTo(balance.minimumStock)) {
      alerts.push({ ...base, kind: 'RUPTURE' });
    }
    if (balance.maximumStock != null && quantity.greaterThan(balance.maximumStock)) {
      alerts.push({ ...base, kind: 'EXCESS' });
    }
    if (quantity.greaterThan(0) && !balance.locationId) {
      alerts.push({ ...base, kind: 'UNADDRESSED' });
    } else if (!quantity.eq(addressed)) {
      alerts.push({ ...base, kind: 'INCONSISTENT' });
    }
  }

  const horizon = dayOffset(input.today, EXPIRING_WINDOW_DAYS);
  for (const position of input.positions) {
    if (!position.expiresOn || new Decimal(position.quantity).lessThanOrEqualTo(0)) continue;
    if (position.expiresOn > horizon) continue;
    alerts.push({
      kind: position.expiresOn < input.today ? 'EXPIRED' : 'EXPIRING',
      productId: position.productId,
      productName: position.productName,
      sku: position.sku,
      warehouseId: position.warehouseId,
      warehouseName: position.warehouseName,
      locationCode: position.locationCode,
      lotCode: position.lotCode || null,
      quantity: Number(position.quantity),
      expiresOn: position.expiresOn,
    });
  }

  return alerts;
}

export interface TaskSnapshot {
  status: string;
  warehouseName: string;
  assignedToName: string | null;
}

export function buildWarehouseKpis(tasks: TaskSnapshot[]) {
  const open = tasks.filter((task) => task.status !== 'CANCELED');
  const count = (status: string) => open.filter((task) => task.status === status).length;
  const byWarehouse = new Map<string, number>();
  const byAssignee = new Map<string, number>();
  for (const task of open) {
    byWarehouse.set(task.warehouseName, (byWarehouse.get(task.warehouseName) ?? 0) + 1);
    const name = task.assignedToName ?? 'Sem responsável';
    byAssignee.set(name, (byAssignee.get(name) ?? 0) + 1);
  }
  return {
    pending: count('PENDING'),
    inProgress: count('IN_PROGRESS'),
    toCheck: count('COMPLETED'),
    toShip: count('CHECKED'),
    byWarehouse: [...byWarehouse.entries()].map(([warehouseName, openTasks]) => ({
      warehouseName,
      openTasks,
    })),
    byAssignee: [...byAssignee.entries()].map(([name, openTasks]) => ({ name, openTasks })),
  };
}
