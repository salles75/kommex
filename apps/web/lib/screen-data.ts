'use client';

import {
  ApiError,
  apiFetch,
  canSession,
  normalizeAuditEvents,
  normalizeCustomers,
  normalizeDashboard,
  normalizeLocations,
  normalizeOrders,
  normalizePriceLists,
  normalizeProducts,
  normalizePurchaseOrders,
  normalizePurchaseReturns,
  normalizeSalesReturns,
  normalizeStock,
  normalizeSuppliers,
  normalizeWarehouses,
} from '@/lib/api';
import { readRecord, saveRecord } from '@/lib/pdv-counter';
import type { ResourceCacheRef } from '@/lib/resource-cache';
import { loadSession } from '@/lib/session';
import type {
  CustomerView,
  ProductView,
  PurchaseOrderView,
  StockView,
  WarehouseLocationView,
  WarehouseView,
} from '@/lib/types';

export const dashboardResource = { key: 'screen:dashboard', tags: ['dashboard'] } as const;
export const dashboardAuditResource = {
  key: 'screen:audit:dashboard',
  tags: ['audit'],
} as const;
export const customerResource: ResourceCacheRef = { key: 'screen:customers', tags: ['customers'] };
export const productResource: ResourceCacheRef = { key: 'screen:products', tags: ['products'] };
export const supplierResource: ResourceCacheRef = { key: 'screen:suppliers', tags: ['suppliers'] };
export const priceListResource: ResourceCacheRef = {
  key: 'screen:pricing-lists',
  tags: ['pricing'],
};
export const purchaseResource: ResourceCacheRef = {
  key: 'screen:purchases',
  tags: ['purchases'],
};
export const salesResource: ResourceCacheRef = {
  key: 'screen:sales',
  tags: ['sales', 'customers', 'inventory'],
};
export const stockResource: ResourceCacheRef = {
  key: 'screen:stock',
  tags: ['inventory', 'products'],
};
export const financeResource: ResourceCacheRef = {
  key: 'screen:finance',
  tags: ['finance', 'customers', 'suppliers'],
};
export const pdvResource: ResourceCacheRef = {
  key: 'screen:pdv',
  tags: ['products', 'customers', 'inventory', 'purchases', 'cash', 'product-packages'],
};
export const cashResource: ResourceCacheRef = {
  key: 'screen:cash',
  tags: ['cash', 'inventory'],
};
export const returnResource: ResourceCacheRef = {
  key: 'screen:returns',
  tags: ['sales', 'purchases'],
};
export const wmsResource: ResourceCacheRef = { key: 'screen:wms', tags: ['wms'] };
export const fiscalResource: ResourceCacheRef = { key: 'screen:fiscal', tags: ['fiscal'] };
export const organizationResource: ResourceCacheRef = {
  key: 'screen:organization',
  tags: ['organization', 'branches'],
};
export const printerResource: ResourceCacheRef = { key: 'screen:printers', tags: ['printing'] };
export const userResource: ResourceCacheRef = { key: 'screen:users', tags: ['users'] };
export const jobFunctionResource: ResourceCacheRef = {
  key: 'screen:organization-roles',
  tags: ['organization-roles'],
};
export const warehouseResource: ResourceCacheRef = {
  key: 'screen:warehouses',
  tags: ['inventory'],
};

export function loadDashboard() {
  return apiFetch('dashboard').then((payload) => normalizeDashboard(payload));
}

export async function loadRecentAudit() {
  try {
    return normalizeAuditEvents(await apiFetch('audit/events?limit=5'));
  } catch (caught) {
    if (caught instanceof ApiError && (caught.status === 401 || caught.status === 403)) return null;
    throw caught;
  }
}

export function loadCustomers() {
  return apiFetch('customers').then((payload) => normalizeCustomers(payload));
}

export function loadProducts() {
  return apiFetch('products').then((payload) => normalizeProducts(payload));
}

export function loadSuppliers() {
  return apiFetch('suppliers').then((payload) => normalizeSuppliers(payload));
}

export function loadPriceLists() {
  return apiFetch('pricing/lists').then((payload) => normalizePriceLists(payload));
}

export function loadPurchaseOrders() {
  return apiFetch('purchases/orders').then((payload) => normalizePurchaseOrders(payload));
}

let salesFromCache = false;

export function salesLoadedFromCache(): boolean {
  return salesFromCache;
}

async function fetchSales() {
  const [ordersPayload, customersPayload, warehousesPayload] = await Promise.all([
    apiFetch('sales/orders'),
    apiFetch('customers'),
    apiFetch('inventory/warehouses'),
  ]);
  const customers = new Map(
    normalizeCustomers(customersPayload).map((customer) => [customer.id, customer.name]),
  );
  const warehouses = new Map(
    normalizeWarehouses(warehousesPayload).map((warehouse) => [warehouse.id, warehouse.name]),
  );
  return normalizeOrders(ordersPayload).map((order) => ({
    ...order,
    customerName:
      order.customerName ?? (order.customerId ? customers.get(order.customerId) : null) ?? null,
    warehouseName: order.warehouseName ?? warehouses.get(order.warehouseId) ?? null,
  }));
}

export async function loadSales() {
  try {
    const orders = await fetchSales();
    salesFromCache = false;
    if (typeof indexedDB !== 'undefined') await saveRecord('sales', orders).catch(() => undefined);
    return orders;
  } catch (error) {
    if (typeof indexedDB === 'undefined') throw error;
    const saved = await readRecord<Awaited<ReturnType<typeof fetchSales>>>('sales').catch(() => null);
    if (!saved) throw error;
    salesFromCache = true;
    return saved;
  }
}

export async function loadStock() {
  const [stockPayload, productPayload, warehousesPayload, locationsPayload, session] =
    await Promise.all([
      apiFetch('inventory/stock'),
      apiFetch('products'),
      apiFetch('inventory/warehouses'),
      apiFetch('inventory/locations'),
      loadSession().catch(() => null),
    ]);
  return {
    stock: normalizeStock(stockPayload),
    products: normalizeProducts(productPayload),
    warehouses: normalizeWarehouses(warehousesPayload).filter((warehouse) => warehouse.active),
    locations: normalizeLocations(locationsPayload).filter((location) => location.active),
    canAdjust: canSession(session, 'inventory.adjust'),
  };
}

interface FinanceTitle {
  id: string;
  amount: string;
  balance: string;
  dueDate: string;
  status: string;
  installment?: number;
  customerId?: string;
  supplierId?: string;
  salesOrderId?: string;
  purchaseOrderId?: string;
}

export async function loadFinance() {
  const [receivables, payables, customers, suppliers, session] = await Promise.all([
    apiFetch<FinanceTitle[]>('finance/receivables'),
    apiFetch<FinanceTitle[]>('finance/payables'),
    namedRecords('customers'),
    namedRecords('suppliers'),
    loadSession().catch(() => null),
  ]);
  return {
    receivables,
    payables,
    customers,
    suppliers,
    canSettle: canSession(session, 'finance.settle'),
  };
}

async function namedRecords(path: 'customers' | 'suppliers'): Promise<Map<string, string>> {
  try {
    const payload = await apiFetch(path);
    const rows = path === 'customers' ? normalizeCustomers(payload) : normalizeSuppliers(payload);
    return new Map(rows.map((row) => [row.id, row.name]));
  } catch {
    return new Map();
  }
}

interface ProductPackageView {
  id: string;
  productId: string;
  name: string;
  factor: string | number;
}

interface CashSession {
  id: string;
  status: string;
  registerId: string;
  openingAmount: string;
  openedBy: string | null;
}

export async function loadPdv(): Promise<{
  products: ProductView[];
  customers: CustomerView[];
  warehouses: WarehouseView[];
  locations: WarehouseLocationView[];
  stock: StockView[];
  purchases: PurchaseOrderView[];
  packages: ProductPackageView[];
  sessions: CashSession[];
  registers: CashRegister[];
  branches: OrganizationProfile['branches'];
}> {
  const [products, customers, warehouses, locations, stock, purchases, sessions, packages, registers, organization] =
    await Promise.all([
      apiFetch('products'),
      apiFetch('customers'),
      apiFetch('inventory/warehouses'),
      apiFetch('inventory/locations'),
      apiFetch('inventory/stock'),
      apiFetch('purchases/orders'),
      apiFetch<CashSession[]>('cash/sessions'),
      apiFetch<ProductPackageView[]>('product-packages'),
      apiFetch<CashRegister[]>('cash/registers'),
      apiFetch<OrganizationProfile>('organization'),
    ]);
  return {
    products: normalizeProducts(products).filter((product) => product.active),
    customers: normalizeCustomers(customers),
    warehouses: normalizeWarehouses(warehouses).filter((warehouse) => warehouse.active),
    locations: normalizeLocations(locations).filter((location) => location.active),
    stock: normalizeStock(stock),
    purchases: normalizePurchaseOrders(purchases),
    packages,
    sessions,
    registers,
    branches: organization.branches,
  };
}

interface CashRegister {
  id: string;
  name: string;
  warehouseId: string;
  branchId: string;
}

interface CashDrawerSession {
  id: string;
  status: string;
  registerId: string;
  openingAmount: string;
  expectedCash: string | null;
  countedCash: string | null;
  differenceCash: string | null;
  openedBy: string | null;
  openedAt: string | null;
  closedAt: string | null;
}

export async function loadCash() {
  const [registers, sessions, warehouses] = await Promise.all([
    apiFetch<CashRegister[]>('cash/registers'),
    apiFetch<CashDrawerSession[]>('cash/sessions'),
    apiFetch('inventory/warehouses'),
  ]);
  return {
    registers,
    sessions,
    warehouses: normalizeWarehouses(warehouses).filter((warehouse) => warehouse.active),
  };
}

export async function loadReturns() {
  const [sales, purchases] = await Promise.all([
    normalizeSalesReturns(await apiFetch('sales/returns')),
    normalizePurchaseReturns(await apiFetch('purchases/returns')),
  ]);
  return [...sales, ...purchases].sort((left, right) =>
    (right.createdAt ?? '').localeCompare(left.createdAt ?? ''),
  );
}

export interface PickingTask {
  id: string;
  number: string;
  salesOrderId: string;
  warehouseName: string;
  status: string;
  assignedToName: string | null;
  createdAt: string;
  replicaSyncedAt?: string | null;
}

export async function loadPickingTasks() {
  const response = await apiFetch('wms/picking-tasks');
  return response as PickingTask[];
}

export interface WarehouseAlert {
  kind: string;
  productName: string;
  sku: string;
  warehouseName: string;
  locationCode: string | null;
  lotCode: string | null;
  quantity: number;
  expiresOn: string | null;
}

export interface WarehouseOverview {
  alerts: WarehouseAlert[];
  kpis: {
    pending: number;
    inProgress: number;
    toCheck: number;
    toShip: number;
    byWarehouse: Array<{ warehouseName: string; openTasks: number }>;
    byAssignee: Array<{ name: string; openTasks: number }>;
  };
}

export async function loadWarehouseOverview() {
  return (await apiFetch('wms/overview')) as WarehouseOverview;
}

export interface FiscalDocument {
  id: string;
  kind: string;
  status: string;
  number: number | null;
  providerProtocol: string | null;
  accessKey: string | null;
  rejectionReason: string | null;
  salesOrderId: string | null;
  purpose?: string;
  referencedAccessKey?: string | null;
  taxBaseTotal: string | null;
  icmsTotal: string | null;
  pisTotal: string | null;
  cofinsTotal: string | null;
  environment?: string | null;
  hasXml?: boolean | null;
}

export function loadFiscalDocuments() {
  return apiFetch<FiscalDocument[]>('fiscal/documents');
}

export interface OrganizationProfile {
  organization: {
    name: string;
    document: string | null;
    stateRegistration: string | null;
    taxRegime: string | null;
    ibsCbsEmission?: boolean;
    city: string | null;
    state: string | null;
    street: string | null;
    number: string | null;
    district: string | null;
    zipCode: string | null;
    cityCode: string | null;
    pixKey?: string | null;
    pixKeyType?: string | null;
    bankName?: string | null;
    bankAgency?: string | null;
    bankAccount?: string | null;
    bankAccountDigit?: string | null;
    bankAccountType?: string | null;
    baseComputerId?: string | null;
    baseComputerName?: string | null;
    baseComputerAt?: string | null;
  } | null;
  branches: Array<{
    id: string;
    name: string;
    city: string | null;
    state: string | null;
    fiscalEnvironment: string;
    crt: string | null;
    nfceSeries: string;
    nfeSeries: string;
    nfceMaxAmount?: string | number | null;
    nfceContingencyMaxAmount?: string | number | null;
    nfceCscId: string | null;
    nfceCscToken: string | null;
  }>;
}

export function loadOrganization() {
  return apiFetch<OrganizationProfile>('organization');
}

export interface PrinterView {
  id: string;
  name: string;
  role: 'RECEIPT' | 'QUOTE' | 'INVOICE';
  paper: 'THERMAL_58' | 'THERMAL_80' | 'A4';
  copies: number;
  active: boolean;
  isDefault: boolean;
  systemName?: string | null;
  networkHost?: string | null;
  networkPort?: number | null;
}

export function loadPrinters() {
  return apiFetch<PrinterView[]>('printing/printers');
}

export interface Member {
  id: string;
  name: string;
  email: string;
  role: 'OWNER' | 'ADMIN' | 'MEMBER' | 'CASHIER' | 'SELLER';
  roleId: string | null;
  roleName: string | null;
  protected: boolean | null;
  active: boolean;
  commissionPercent: string | number | null;
}

export function loadUsers() {
  return apiFetch<Member[]>('users');
}

export interface JobFunction {
  id: string;
  name: string;
  permissions: string[];
  protected: boolean;
  active: boolean;
  memberCount: number;
}

export function loadJobFunctions() {
  return apiFetch<JobFunction[]>('organization-roles');
}

export function loadActiveWarehouses() {
  return apiFetch('inventory/warehouses').then((payload) =>
    normalizeWarehouses(payload).filter((warehouse) => warehouse.active),
  );
}

export async function loadAudit(entityType: string) {
  const query = new URLSearchParams({ limit: '100' });
  if (entityType !== 'ALL') query.set('entityType', entityType);
  return normalizeAuditEvents(await apiFetch(`audit/events?${query.toString()}`));
}

export interface SalesReport {
  from: string;
  to: string;
  confirmedCount: number;
  canceledCount: number;
  total: number;
  averageTicket: number | null;
  byDay: Array<{ day: string; orders: number; total: number }>;
  bySeller: Array<{
    sellerUserId: string | null;
    sellerName: string;
    orders: number;
    sales: number;
    commissionPercent: number;
    commission: number;
  }>;
}

export interface StockReportRow {
  productId: string;
  sku: string;
  name: string;
  minimumStock: number | null;
  quantity: number;
  inbound: number;
  outbound: number;
  net: number;
}

export interface StockReport {
  from: string;
  to: string;
  productCount: number;
  quantity: number;
  inbound: number;
  outbound: number;
  net: number;
  byType: Array<{ type: string; inbound: number; outbound: number }>;
  rows: StockReportRow[];
  belowMinimum: Array<{
    productId: string;
    sku: string;
    name: string;
    quantity: number;
    minimumStock: number;
  }>;
}

export function loadSalesReport(from: string, to: string) {
  const query = new URLSearchParams({ from, to });
  return apiFetch<SalesReport>(`reports/sales?${query.toString()}`);
}

export function loadStockReport(from: string, to: string) {
  const query = new URLSearchParams({ from, to });
  return apiFetch<StockReport>(`reports/stock?${query.toString()}`);
}

export interface AbcReportQuery {
  from: string;
  to: string;
  warehouseId?: string;
  seller?: string;
  category?: string;
  brand?: string;
  channel?: string;
  metric?: 'value' | 'quantity';
}

export interface AbcReport {
  from: string;
  to: string;
  metric: 'value' | 'quantity';
  warehouseId: string | null;
  seller: string | null;
  category: string | null;
  brand: string | null;
  channel: string | null;
  productCount: number;
  quantity: number;
  total: number;
  classes: Array<{ class: 'A' | 'B' | 'C'; products: number; quantity: number; total: number; share: number }>;
  rows: Array<{
    productId: string;
    sku: string;
    name: string;
    category: string;
    brand: string;
    quantity: number;
    total: number;
    share: number;
    cumulative: number;
    class: 'A' | 'B' | 'C';
  }>;
  options: {
    warehouses: Array<{ id: string; name: string }>;
    sellers: Array<{ id: string; name: string }>;
    categories: string[];
    brands: string[];
    channels: Array<{ id: string; label: string }>;
  };
}

export function loadAbcReport(input: AbcReportQuery) {
  const query = new URLSearchParams({ from: input.from, to: input.to });
  if (input.warehouseId) query.set('warehouseId', input.warehouseId);
  if (input.seller) query.set('seller', input.seller);
  if (input.category) query.set('category', input.category);
  if (input.brand) query.set('brand', input.brand);
  if (input.channel) query.set('channel', input.channel);
  if (input.metric) query.set('metric', input.metric);
  return apiFetch<AbcReport>(`reports/abc?${query.toString()}`);
}
