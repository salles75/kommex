import type {
  CreatePurchaseOrderRequest,
  CreateSupplierRequest,
  PurchaseOrderStatus as ContractPurchaseOrderStatus,
  SupplierKind as ContractSupplierKind,
  SupplierStatus as ContractSupplierStatus,
  SupplierTaxPayerType as ContractSupplierTaxPayerType,
} from '@/lib/contract-types';

export interface OrganizationView {
  id: string;
  name: string;
  slug: string;
}

export interface SessionUserView {
  id: string;
  name: string;
  email: string;
  role: string;
  permissions?: string[];
  organization: OrganizationView | null;
}

export interface AuditEventView {
  id: string;
  actorUserId: string | null;
  actorEmail: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface DashboardView {
  customers: number | null;
  products: number | null;
  orders: number | null;
  revenue: number | null;
  stockQuantity: number | null;
  reservedStockQuantity?: number;
  suppliers?: number;
  openPurchaseOrders?: number;
  openTransfers?: number;
  openReturns?: number;
}

export interface CustomerView {
  id: string;
  code: string;
  kind: 'PERSON' | 'COMPANY';
  name: string;
  tradeName: string | null;
  document: string | null;
  stateRegistration: string | null;
  municipalRegistration: string | null;
  taxPayerType: string | null;
  contactName: string | null;
  email: string | null;
  phone: string | null;
  mobile: string | null;
  birthDate: string | null;
  zipCode: string | null;
  street: string | null;
  number: string | null;
  complement: string | null;
  district: string | null;
  city: string | null;
  cityCode: string | null;
  state: string | null;
  country: string | null;
  creditLimit: number | null;
  paymentTermsDays: number | null;
  priceListId: string | null;
  priceListName: string | null;
  notes: string | null;
  status: 'ACTIVE' | 'INACTIVE' | 'BLOCKED';
  createdAt: string | null;
  updatedAt: string | null;
}

export type SupplierKind = ContractSupplierKind;
export type SupplierTaxPayerType = ContractSupplierTaxPayerType;
export type SupplierStatus = ContractSupplierStatus;

export interface SupplierView {
  id: string;
  code: string;
  kind: SupplierKind;
  name: string;
  tradeName: string | null;
  document: string | null;
  stateRegistration: string | null;
  municipalRegistration: string | null;
  taxPayerType: SupplierTaxPayerType;
  contactName: string | null;
  email: string | null;
  phone: string | null;
  mobile: string | null;
  zipCode: string | null;
  street: string | null;
  number: string | null;
  complement: string | null;
  district: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  notes: string | null;
  status: SupplierStatus;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface ProductView {
  id: string;
  kind: 'PRODUCT' | 'SERVICE';
  name: string;
  sku: string | null;
  code: string | null;
  barcode: string | null;
  description: string | null;
  category: string | null;
  brand: string | null;
  unit: 'UN' | 'PC' | 'CX' | 'KG' | 'G' | 'L' | 'ML' | 'M' | 'M2' | 'M3';
  costPrice: number | null;
  price: number | null;
  minimumPrice: number | null;
  wholesalePrice: number | null;
  maxDiscountPercent: number | null;
  markupPercent: number | null;
  wholesaleMarkupPercent: number | null;
  trackStock: boolean;
  minimumStockMode: 'AUTOMATIC' | 'MANUAL';
  coverageDays: number | null;
  minimumStock: number | null;
  maximumStock: number | null;
  storageType: string | null;
  preferredLocationId: string | null;
  suggestedMinimumStock: number | null;
  effectiveMinimumStock: number | null;
  averageDailySales: number | null;
  salesLookbackDays: number | null;
  minimumStockSource: 'AUTOMATIC' | 'MANUAL' | 'NONE' | null;
  ncm: string | null;
  cest: string | null;
  originCode: string | null;
  taxRate: number | null;
  cfopInternal?: string | null;
  cfopInterstate?: string | null;
  icmsCst?: string | null;
  icmsCsosn?: string | null;
  pisCst?: string | null;
  cofinsCst?: string | null;
  icmsRate?: number | null;
  icmsDestinationRate?: number | null;
  pisRate?: number | null;
  cofinsRate?: number | null;
  ibsCbsCst?: string | null;
  cClassTrib?: string | null;
  grossWeight: number | null;
  netWeight: number | null;
  dimensionsLength: number | null;
  dimensionsWidth: number | null;
  dimensionsHeight: number | null;
  notes: string | null;
  status: 'ACTIVE' | 'INACTIVE';
  active: boolean;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface StockView {
  id: string;
  productId: string;
  productName: string;
  sku: string | null;
  warehouseId: string;
  warehouseName: string;
  quantity: number;
  reservedQuantity: number;
  availableQuantity: number;
  minimumQuantity: number | null;
  suggestedMinimumQuantity: number | null;
  minimumStockMode: 'AUTOMATIC' | 'MANUAL' | null;
  minimumStockSource: 'AUTOMATIC' | 'MANUAL' | 'NONE' | null;
  locationId: string | null;
  locationCode: string | null;
  locationName: string | null;
  locationAisle: string | null;
  locationRack: string | null;
  locationShelf: string | null;
  locationBin: string | null;
  storageType: string | null;
}

export interface LocationOccupantView {
  productId: string;
  productName: string;
  sku: string | null;
  quantity: number;
}

export interface WarehouseLocationView {
  id: string;
  warehouseId: string;
  warehouseName: string;
  code: string;
  name: string;
  storageType: string;
  occupancyMode: 'SHARED' | 'EXCLUSIVE';
  capacityQuantity: number | null;
  occupiedQuantity: number;
  remainingQuantity: number | null;
  occupantCount: number;
  empty: boolean;
  occupants: LocationOccupantView[];
  aisle: string | null;
  rack: string | null;
  shelf: string | null;
  bin: string | null;
  isDefault: boolean;
  active: boolean;
}

export interface NfePreviewItemView {
  itemNumber: number;
  sku: string;
  barcode: string | null;
  name: string;
  ncm: string | null;
  unit: string;
  quantity: number;
  unitCost: number;
  lineTotal: number;
  match: 'SKU' | 'BARCODE' | 'NONE';
  productId: string | null;
  productName: string | null;
}

export interface NfePreviewView {
  accessKey: string;
  number: string;
  series: string;
  issuedAt: string | null;
  supplier: {
    document: string;
    name: string;
    stateRegistration: string | null;
    matched: boolean;
    supplierId: string | null;
    supplierName: string | null;
  };
  alreadyImported: boolean;
  existingPurchaseOrderId: string | null;
  items: NfePreviewItemView[];
  unmatchedCount: number;
}

export interface WarehouseView {
  id: string;
  branchId: string;
  branchName: string;
  name: string;
  code: string | null;
  description: string | null;
  zipCode: string | null;
  street: string | null;
  number: string | null;
  complement: string | null;
  district: string | null;
  city: string | null;
  state: string | null;
  contactName: string | null;
  phone: string | null;
  notes: string | null;
  active: boolean;
}

export interface OrderItemView {
  productId: string;
  productName: string;
  quantity: number;
  unitPrice: number | null;
  lineTotal: number | null;
}

export interface OrderView {
  id: string;
  number: string;
  customerId: string | null;
  customerName: string | null;
  warehouseId: string;
  warehouseName: string | null;
  priceListId: string | null;
  priceListName: string | null;
  status: string;
  channel?: string;
  carrierName?: string | null;
  customerTaxPayerType?: 'CONTRIBUTOR' | 'EXEMPT' | 'NON_CONTRIBUTOR' | null;
  customerState?: string | null;
  issuerState?: string | null;
  fiscalStatus?: string;
  reserved: boolean;
  total: number | null;
  createdAt: string | null;
  canceledAt: string | null;
  replicaSyncedAt?: string | null;
  items: OrderItemView[];
}

export type PurchaseOrderStatus = ContractPurchaseOrderStatus;

export interface PurchaseOrderItemView {
  id: string | null;
  productId: string;
  productName: string | null;
  productSku: string | null;
  barcode: string | null;
  quantity: number;
  unitCost: number;
  lineTotal: number;
  lotCode?: string | null;
  expiresOn?: string | null;
}

export interface PurchaseOrderView {
  id: string;
  number: string;
  supplierId: string;
  supplierName: string | null;
  warehouseId: string;
  warehouseName: string | null;
  status: PurchaseOrderStatus;
  total: number;
  notes: string | null;
  nfeAccessKey: string | null;
  nfeNumber: string | null;
  nfeSeries: string | null;
  nfeIssuedAt: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  approvedAt: string | null;
  receivedAt: string | null;
  canceledAt: string | null;
  idempotent: boolean | null;
  items: PurchaseOrderItemView[];
}

export type SupplierPayload = CreateSupplierRequest;
export type CreatePurchaseOrderPayload = CreatePurchaseOrderRequest;

export type PriceListKind = 'RETAIL' | 'WHOLESALE' | 'PROMOTIONAL';
export type PriceListStatus = 'ACTIVE' | 'INACTIVE';

export interface PriceListItemView {
  id: string | null;
  productId: string;
  productName: string | null;
  sku: string | null;
  price: number;
}

export interface PriceListView {
  id: string;
  code: string;
  name: string;
  kind: PriceListKind;
  validFrom: string | null;
  validTo: string | null;
  isDefault: boolean;
  maxDiscountPercent: number | null;
  markupPercent: number | null;
  status: PriceListStatus;
  createdAt: string | null;
  updatedAt: string | null;
  items: PriceListItemView[];
}

export type InventoryTransferStatus = 'DRAFT' | 'COMPLETED' | 'CANCELED';

export interface InventoryTransferItemView {
  id: string | null;
  productId: string;
  productName: string | null;
  sku: string | null;
  quantity: number;
}

export interface InventoryTransferView {
  id: string;
  number: string;
  fromWarehouseId: string;
  fromWarehouseName: string | null;
  toWarehouseId: string;
  toWarehouseName: string | null;
  status: InventoryTransferStatus;
  notes: string | null;
  createdAt: string | null;
  completedAt: string | null;
  canceledAt: string | null;
  items: InventoryTransferItemView[];
}

export type DocumentStatus = 'DRAFT' | 'CONFIRMED' | 'CANCELED';

export interface SalesReturnItemView {
  id: string | null;
  productId: string;
  productName: string | null;
  sku: string | null;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

export interface SalesReturnView {
  id: string;
  number: string;
  kind: 'SALE';
  salesOrderId: string;
  warehouseId: string;
  warehouseName: string | null;
  status: DocumentStatus;
  total: number;
  notes: string | null;
  createdAt: string | null;
  confirmedAt: string | null;
  canceledAt: string | null;
  items: SalesReturnItemView[];
}

export interface PurchaseReturnItemView {
  id: string | null;
  productId: string;
  productName: string | null;
  sku: string | null;
  quantity: number;
  unitCost: number;
  lineTotal: number;
}

export interface PurchaseReturnView {
  id: string;
  number: string;
  kind: 'PURCHASE';
  purchaseOrderId: string;
  warehouseId: string;
  warehouseName: string | null;
  status: DocumentStatus;
  total: number;
  notes: string | null;
  createdAt: string | null;
  confirmedAt: string | null;
  canceledAt: string | null;
  items: PurchaseReturnItemView[];
}

export type ReturnView = SalesReturnView | PurchaseReturnView;
