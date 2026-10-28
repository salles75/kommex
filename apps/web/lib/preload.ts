'use client';

import { apiFetch, canSession } from '@/lib/api';
import { prefetchResource, type ResourceCacheRef } from '@/lib/resource-cache';
import { loadSession } from '@/lib/session';
import type { SessionUserView } from '@/lib/types';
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
  '/marketplace/vendas': [
    {
      cache: { key: 'marketplace/orders', tags: ['marketplace'] },
      load: () => apiFetch('marketplace/orders'),
      permission: 'marketplace.manage',
    },
  ],
  '/marketplace/metricas': [
    {
      cache: { key: 'marketplace/performance?days=7', tags: ['marketplace'] },
      load: () => apiFetch('marketplace/performance?days=7'),
      permission: 'marketplace.manage',
    },
  ],
  '/marketplace/apis': [
    {
      cache: { key: 'marketplace/apps', tags: ['marketplace'] },
      load: () => apiFetch('marketplace/apps'),
      permission: 'marketplace.manage',
    },
    {
      cache: { key: 'marketplace', tags: ['marketplace'] },
      load: () => apiFetch('marketplace'),
      permission: 'marketplace.manage',
    },
  ],
  '/marketplace/inteligencia': [
    {
      cache: { key: 'products', tags: ['products'] },
      load: () => apiFetch('products'),
      permission: 'marketplace.manage',
    },
  ],
  '/marketplace': [
    {
      cache: { key: 'marketplace', tags: ['marketplace'] },
      load: () => apiFetch('marketplace'),
      permission: 'marketplace.manage',
    },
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

const routeOrder = Object.keys(routeJobs).sort((left, right) => right.length - left.length);

export async function prefetchRoute(
  href: string,
  knownSession?: SessionUserView | null,
): Promise<void> {
  const path = href.split('?')[0] || '/';
  const match = routeOrder.find((route) => path === route || path.startsWith(`${route}/`));
  if (!match) return;
  const session = knownSession === undefined ? await loadSession().catch(() => null) : knownSession;
  const jobs = routeJobs[match].filter((job) => !job.permission || canSession(session, job.permission));
  await Promise.all(jobs.map((job) => prefetchResource(job.cache.key, job.load, job.cache.tags)));
}

let warming = false;

export function warmShell(
  currentPath: string,
  hrefs: readonly string[],
  prefetchPage: (href: string) => void,
): void {
  if (warming) return;
  warming = true;
  const wanted = new Set<string>(['/vendas', '/fiscal', '/produtos', '/clientes', ...hrefs, ...warmOrder]);
  const queue = [...wanted].filter((href) => (href.split('?')[0] || '/') !== currentPath);
  for (const href of queue) prefetchPage(href);

  let cursor = 0;
  async function worker(session: SessionUserView | null) {
    while (cursor < queue.length) {
      const route = queue[cursor];
      cursor += 1;
      await prefetchRoute(route, session);
    }
  }

  void loadSession()
    .catch(() => null)
    .then((session) => Promise.all([worker(session), worker(session), worker(session), worker(session)]))
    .then(() => undefined);
}
