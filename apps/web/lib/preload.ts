'use client';

import { canSession } from '@/lib/api';
import { prefetchResource, type ResourceCacheRef } from '@/lib/resource-cache';
import { loadSession } from '@/lib/session';
import {
  cashResource,
  customerResource,
  dashboardAuditResource,
  dashboardResource,
  financeResource,
  fiscalResource,
  loadActiveWarehouses,
  loadAudit,
  loadCash,
  loadCustomers,
  loadDashboard,
  loadFinance,
  loadFiscalDocuments,
  jobFunctionResource,
  loadJobFunctions,
  loadOrganization,
  loadPdv,
  loadPickingTasks,
  loadPriceLists,
  loadPrinters,
  loadProducts,
  loadPurchaseOrders,
  loadRecentAudit,
  loadReports,
  loadReturns,
  loadSales,
  loadStock,
  loadSuppliers,
  loadUsers,
  organizationResource,
  pdvResource,
  priceListResource,
  printerResource,
  productResource,
  purchaseResource,
  returnResource,
  salesResource,
  stockResource,
  supplierResource,
  userResource,
  warehouseResource,
  wmsResource,
} from '@/lib/screen-data';

type WarmJob = {
  cache: ResourceCacheRef;
  load: () => Promise<unknown>;
  permission?: string;
};

const today = () => new Date().toISOString().slice(0, 10);

const routeJobs: Record<string, WarmJob[]> = {
  '/dashboard': [
    { cache: dashboardResource, load: loadDashboard },
    { cache: dashboardAuditResource, load: loadRecentAudit, permission: 'audit.read' },
  ],
  '/vendas': [{ cache: salesResource, load: loadSales }],
  '/pdv': [{ cache: pdvResource, load: loadPdv }],
  '/estoque': [{ cache: stockResource, load: loadStock }],
  '/financeiro': [{ cache: financeResource, load: loadFinance }],
  '/clientes': [{ cache: customerResource, load: loadCustomers }],
  '/produtos': [{ cache: productResource, load: loadProducts }],
  '/fornecedores': [{ cache: supplierResource, load: loadSuppliers }],
  '/precos': [{ cache: priceListResource, load: loadPriceLists }],
  '/compras': [{ cache: purchaseResource, load: loadPurchaseOrders }],
  '/caixa': [{ cache: cashResource, load: loadCash }],
  '/devolucoes': [{ cache: returnResource, load: loadReturns }],
  '/wms': [{ cache: wmsResource, load: loadPickingTasks }],
  '/fiscal': [{ cache: fiscalResource, load: loadFiscalDocuments }],
  '/relatorios': [
    {
      cache: { key: `screen:reports:${today()}`, tags: ['reports'] },
      load: () => loadReports(today()),
      permission: 'reports.read',
    },
  ],
  '/empresa': [{ cache: organizationResource, load: loadOrganization }],
  '/impressoras': [{ cache: printerResource, load: loadPrinters, permission: 'organization.write' }],
  '/usuarios': [
    { cache: userResource, load: loadUsers, permission: 'users.manage' },
    { cache: jobFunctionResource, load: loadJobFunctions, permission: 'users.manage' },
  ],
  '/funcoes': [{ cache: jobFunctionResource, load: loadJobFunctions, permission: 'users.manage' }],
  '/auditoria': [
    {
      cache: { key: 'screen:audit:ALL', tags: ['audit'] },
      load: () => loadAudit('ALL'),
      permission: 'audit.read',
    },
  ],
  '/compras/importar-nfe': [
    { cache: warehouseResource, load: loadActiveWarehouses, permission: 'purchases.nfe.import' },
  ],
};

const warmOrder = [
  '/dashboard',
  '/vendas',
  '/clientes',
  '/produtos',
  '/estoque',
  '/financeiro',
  '/fornecedores',
  '/compras',
  '/precos',
  '/caixa',
];

export async function prefetchRoute(href: string): Promise<void> {
  const path = href.split('?')[0] || '/';
  const match = Object.keys(routeJobs)
    .sort((left, right) => right.length - left.length)
    .find((route) => path === route || path.startsWith(`${route}/`));
  if (!match) return Promise.resolve();
  const session = await loadSession().catch(() => null);
  const jobs = routeJobs[match].filter(
    (job) => !job.permission || canSession(session, job.permission),
  );
  return Promise.all(
    jobs.map((job) => prefetchResource(job.cache.key, job.load, job.cache.tags)),
  ).then(() => undefined);
}

export function warmShell(currentPath: string): void {
  const queue = warmOrder.filter((route) => currentPath !== route && !currentPath.startsWith(`${route}/`));
  let cursor = 0;

  async function worker() {
    while (cursor < queue.length) {
      const route = queue[cursor];
      cursor += 1;
      await prefetchRoute(route);
    }
  }

  void worker();
  void worker();
}
