import { buildWarehouseAlerts, buildWarehouseKpis } from './warehouse-alerts';

describe('buildWarehouseAlerts', () => {
  it('flags rupture, excess, missing address and expiry', () => {
    const alerts = buildWarehouseAlerts({
      today: '2026-10-12',
      balances: [
        {
          productId: 'low',
          productName: 'Baixo',
          sku: 'LOW',
          warehouseId: 'wh',
          warehouseName: 'Matriz',
          quantity: '1',
          minimumStock: '5',
          maximumStock: null,
          locationId: 'loc',
        },
        {
          productId: 'high',
          productName: 'Alto',
          sku: 'HIGH',
          warehouseId: 'wh',
          warehouseName: 'Matriz',
          quantity: '20',
          minimumStock: null,
          maximumStock: '10',
          locationId: 'loc',
        },
        {
          productId: 'loose',
          productName: 'Solto',
          sku: 'LOOSE',
          warehouseId: 'wh',
          warehouseName: 'Matriz',
          quantity: '4',
          minimumStock: null,
          maximumStock: null,
          locationId: null,
        },
      ],
      positions: [
        {
          productId: 'low',
          productName: 'Baixo',
          sku: 'LOW',
          warehouseId: 'wh',
          warehouseName: 'Matriz',
          locationCode: 'A-01',
          lotCode: 'L1',
          expiresOn: '2026-10-20',
          quantity: '1',
        },
        {
          productId: 'high',
          productName: 'Alto',
          sku: 'HIGH',
          warehouseId: 'wh',
          warehouseName: 'Matriz',
          locationCode: 'A-02',
          lotCode: '',
          expiresOn: null,
          quantity: '20',
        },
      ],
    });

    expect(alerts.map((alert) => alert.kind)).toEqual([
      'RUPTURE',
      'EXCESS',
      'UNADDRESSED',
      'EXPIRING',
    ]);
  });
});

describe('buildWarehouseKpis', () => {
  it('counts open work by warehouse and person', () => {
    const kpis = buildWarehouseKpis([
      { status: 'PENDING', warehouseName: 'Matriz', assignedToName: 'Ana' },
      { status: 'CHECKED', warehouseName: 'Matriz', assignedToName: null },
      { status: 'CANCELED', warehouseName: 'Filial', assignedToName: 'Ana' },
    ]);

    expect(kpis.pending).toBe(1);
    expect(kpis.toShip).toBe(1);
    expect(kpis.byWarehouse).toEqual([{ warehouseName: 'Matriz', openTasks: 2 }]);
    expect(kpis.byAssignee).toEqual([
      { name: 'Ana', openTasks: 1 },
      { name: 'Sem responsável', openTasks: 1 },
    ]);
  });
});
