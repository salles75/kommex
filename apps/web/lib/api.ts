import {
  generationForPath,
  invalidateResourceTag,
  readFreshGet,
  readGetFlight,
  releaseGetFlight,
  rememberGet,
  retainGetFlight,
  tagOfPath,
} from '@/lib/resource-cache';
import type {
  AuditEventView,
  CustomerView,
  DashboardView,
  DocumentStatus,
  InventoryTransferItemView,
  InventoryTransferStatus,
  InventoryTransferView,
  OrderItemView,
  OrderView,
  PriceListItemView,
  PriceListKind,
  PriceListView,
  ProductView,
  PurchaseOrderItemView,
  PurchaseOrderView,
  PurchaseReturnItemView,
  PurchaseReturnView,
  SalesReturnItemView,
  SalesReturnView,
  SessionUserView,
  StockView,
  SupplierView,
  WarehouseLocationView,
  NfePreviewItemView,
  NfePreviewView,
  WarehouseView,
} from '@/lib/types';

type JsonRecord = Record<string, unknown>;

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

const PROBLEM_MESSAGES: Record<string, string> = {
  CREDIT_BLOCKED: 'Limite de crédito insuficiente para esta venda.',
  CUSTOMER_BLOCKED: 'Cliente inativo ou bloqueado. A venda não pode seguir.',
  DISCOUNT_UNAUTHORIZED: 'Desconto acima do permitido. Um administrador precisa autorizar.',
  INSUFFICIENT_STOCK: 'Estoque insuficiente para esta operação.',
  FORBIDDEN: 'Você não tem permissão para esta operação.',
  ROLE_PROTECTED: 'A função de proprietário fica protegida para a empresa não perder o acesso.',
  ROLE_IN_USE: 'Há pessoas nesta função. Mude o papel delas antes de desativar ou excluir.',
  ROLE_NAME_TAKEN: 'Já existe uma função com esse nome.',
  ROLE_NOT_FOUND: 'Função não encontrada.',
  ROLE_INACTIVE: 'Função inativa não pode ser atribuída.',
  PAYMENT_SHORT: 'O pagamento não cobre o total da venda.',
  PAYMENT_EXCEEDS: 'O troco só pode sair do dinheiro.',
  CASH_SESSION_REQUIRED: 'Abra o caixa antes de vender no balcão.',
  CASH_SESSION_CLOSED: 'O caixa não está aberto.',
  FISCAL_DATA_MISSING: 'Faltam dados fiscais da empresa, da filial ou do produto.',
  FISCAL_PROVIDER_NOT_CONFIGURED: 'Documento na fila. O provedor fiscal ainda não está configurado.',
  FISCAL_ALREADY_AUTHORIZED: 'Cancele o documento fiscal autorizado antes de cancelar a venda.',
  TITLE_SETTLED: 'Há recebimento baixado neste pedido. Estorne o título antes de cancelar.',
  CUSTOMER_REQUIRED: 'Venda a prazo precisa de um cliente.',
};

export function readApiErrorCode(payload: unknown): string | undefined {
  const record = asRecord(payload);
  const explicit = pickString(record, ['code']);
  if (explicit) return explicit.replace(/-/g, '_').toUpperCase();
  const type = pickString(record, ['type']);
  const slug = type?.split('/').pop();
  if (!slug || slug === 'about:blank') return undefined;
  return slug.replace(/-/g, '_').toUpperCase();
}

export async function apiFetch<T = unknown>(path: string, init?: RequestInit): Promise<T> {
  const normalized = path.replace(/^\/+/, '');
  const method = (init?.method ?? 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD') {
    const cached = readFreshGet<T>(normalized);
    if (cached !== undefined) return cached;
    const flight = readGetFlight(normalized);
    if (flight) return flight as Promise<T>;

    const generation = generationForPath(normalized);
    const request = performApiFetch<T>(normalized, init).then((payload) => {
      if (payload !== undefined) rememberGet(normalized, payload, generation);
      return payload;
    });
    retainGetFlight(normalized, request);
    void request.finally(() => releaseGetFlight(normalized, request)).catch(() => undefined);
    return request;
  }

  const payload = await performApiFetch<T>(normalized, init);
  invalidateResourceTag(tagOfPath(normalized));
  return payload;
}

async function performApiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/backend/${path}`, {
    ...init,
    headers: {
      Accept: 'application/json',
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...init?.headers,
    },
  });

  const payload = await readJson(response);
  if (!response.ok) {
    throw new ApiError(readApiMessage(payload), response.status, readApiErrorCode(payload));
  }

  return payload as T;
}

export function readApiMessage(payload: unknown): string {
  const code = readApiErrorCode(payload);
  if (code && PROBLEM_MESSAGES[code]) return PROBLEM_MESSAGES[code];
  const record = asRecord(payload);
  const message = pickString(record, ['message', 'error', 'detail', 'title']);
  return message ?? 'Não foi possível concluir a operação.';
}

export function collectionFrom(payload: unknown): unknown[] {
  if (Array.isArray(payload)) return payload;
  const record = asRecord(payload);

  for (const key of ['data', 'items', 'content', 'results']) {
    const candidate = record[key];
    if (Array.isArray(candidate)) return candidate;
    if (candidate && typeof candidate === 'object') {
      const nested = collectionFromNested(candidate);
      if (nested) return nested;
    }
  }

  throw new ApiError('A lista veio em um formato inesperado.', 502);
}

export function normalizeSession(payload: unknown): SessionUserView {
  const root = unwrapObject(payload);
  const organization = asRecord(root.organization ?? root.organizacao);
  const organizationId = pickString(root, ['organizationId', 'organizacaoId']);
  const organizationSlug = pickString(root, ['organizationSlug', 'organizacaoSlug']);

  return {
    id: requiredString(root, ['id', 'userId'], 'usuário'),
    name: pickString(root, ['name', 'nome', 'fullName']) ?? 'Usuário',
    email: pickString(root, ['email']) ?? '',
    role: pickString(root, ['role', 'perfil']) ?? '',
    permissions: Array.isArray(root.permissions)
      ? root.permissions.filter((value): value is string => typeof value === 'string')
      : undefined,
    organization: Object.keys(organization).length
      ? {
          id: requiredString(organization, ['id'], 'organização'),
          name: pickString(organization, ['name', 'nome']) ?? 'Organização',
          slug: pickString(organization, ['slug']) ?? '',
        }
      : organizationId
        ? {
            id: organizationId,
            name: organizationSlug ?? 'Organização',
            slug: organizationSlug ?? '',
          }
        : null,
  };
}

export function canSession(user: SessionUserView | null, permission: string): boolean {
  if (!user) return false;
  if (user.permissions) return user.permissions.includes(permission);
  return user.role === 'OWNER' || user.role === 'ADMIN';
}

export function normalizeDashboard(payload: unknown): DashboardView {
  const root = unwrapObject(payload);
  const suppliers = pickNumber(root, [
    'suppliers',
    'supplierCount',
    'totalSuppliers',
    'suppliersTotal',
  ]);
  const openPurchaseOrders = pickNumber(root, [
    'openPurchaseOrders',
    'openPurchases',
    'pendingPurchaseOrders',
  ]);
  const reservedStockQuantity = pickNumber(root, ['reservedStockQuantity', 'reservedQuantity']);
  const openTransfers = pickNumber(root, ['openTransfers', 'draftTransfers']);
  const openReturns = pickNumber(root, ['openReturns', 'draftReturns']);
  return {
    customers: pickNumber(root, ['customers', 'customerCount', 'totalCustomers', 'customersTotal']),
    products: pickNumber(root, [
      'products',
      'activeProducts',
      'productCount',
      'totalProducts',
      'productsTotal',
    ]),
    orders: pickNumber(root, ['confirmedOrders', 'pendingOrders', 'ordersPending', 'pendingSales']),
    revenue: pickNumber(root, [
      'confirmedRevenue',
      'monthlySales',
      'salesThisMonth',
      'monthRevenue',
      'revenue',
    ]),
    stockQuantity: pickNumber(root, ['stockQuantity', 'totalStock', 'inventoryQuantity']),
    ...(suppliers !== null ? { suppliers } : {}),
    ...(openPurchaseOrders !== null ? { openPurchaseOrders } : {}),
    ...(reservedStockQuantity !== null ? { reservedStockQuantity } : {}),
    ...(openTransfers !== null ? { openTransfers } : {}),
    ...(openReturns !== null ? { openReturns } : {}),
  };
}

export function normalizeAuditEvents(payload: unknown): {
  items: AuditEventView[];
  total: number;
} {
  const root = unwrapObject(payload);
  const items = collectionFrom(payload).map((item) => {
    const record = asRecord(item);
    return {
      id: requiredString(record, ['id'], 'evento'),
      actorUserId: pickString(record, ['actorUserId']) ?? null,
      actorEmail: pickString(record, ['actorEmail']) ?? null,
      action: requiredString(record, ['action'], 'ação'),
      entityType: requiredString(record, ['entityType'], 'entidade'),
      entityId: pickString(record, ['entityId']) ?? null,
      payload: asRecord(record.payload),
      createdAt: pickString(record, ['createdAt']) ?? '',
    };
  });
  return {
    items,
    total: pickNumber(root, ['total']) ?? items.length,
  };
}

export function normalizeCustomers(payload: unknown): CustomerView[] {
  return collectionFrom(payload).map(normalizeCustomerRecord);
}

export function normalizeProducts(payload: unknown): ProductView[] {
  return collectionFrom(payload).map(normalizeProductRecord);
}

export function normalizeCustomer(payload: unknown): CustomerView {
  return normalizeCustomerRecord(unwrapObject(payload));
}

export function normalizeProduct(payload: unknown): ProductView {
  return normalizeProductRecord(unwrapObject(payload));
}

export function normalizeSuppliers(payload: unknown): SupplierView[] {
  return collectionFrom(payload).map(normalizeSupplierRecord);
}

export function normalizeSupplier(payload: unknown): SupplierView {
  return normalizeSupplierRecord(unwrapEntity(payload, ['supplier', 'fornecedor']));
}

export function normalizePurchaseOrders(payload: unknown): PurchaseOrderView[] {
  return collectionFrom(payload).map(normalizePurchaseOrderRecord);
}

export function normalizePurchaseOrder(payload: unknown): PurchaseOrderView {
  return normalizePurchaseOrderRecord(
    unwrapEntity(payload, ['purchaseOrder', 'order', 'pedidoCompra']),
  );
}

export function normalizeWarehouses(payload: unknown): WarehouseView[] {
  return collectionFrom(payload).map((item) => {
    const root = asRecord(item);
    const branch = asRecord(root.branch ?? root.filial);
    return {
      id: requiredString(root, ['id'], 'depósito'),
      branchId:
        pickString(root, ['branchId', 'filialId']) ?? requiredString(branch, ['id'], 'filial'),
      branchName:
        pickString(root, ['branchName', 'filialNome']) ??
        pickString(branch, ['name', 'nome']) ??
        'Filial não informada',
      name: requiredString(root, ['name', 'nome'], 'depósito'),
      active: pickBoolean(root, ['active', 'isActive', 'ativo']) ?? true,
    };
  });
}

export function normalizeStock(payload: unknown): StockView[] {
  return collectionFrom(payload).map((item) => {
    const root = asRecord(item);
    const product = asRecord(root.product ?? root.produto);
    const warehouse = asRecord(root.warehouse ?? root.deposit ?? root.deposito);
    const productId =
      pickString(root, ['productId', 'produtoId']) ?? requiredString(product, ['id'], 'produto');
    const warehouseId =
      pickString(root, ['warehouseId', 'depositId', 'depositoId']) ??
      requiredString(warehouse, ['id'], 'depósito');

    return {
      id: pickString(root, ['id']) ?? `${productId}-${warehouseId}`,
      productId,
      productName:
        pickString(root, ['productName', 'produtoNome']) ??
        requiredString(product, ['name', 'nome'], 'produto'),
      sku:
        pickString(root, ['sku', 'productSku']) ?? pickString(product, ['sku', 'code', 'codigo']),
      warehouseId,
      warehouseName:
        pickString(root, ['warehouseName', 'depositName', 'depositoNome']) ??
        requiredString(warehouse, ['name', 'nome'], 'depósito'),
      quantity: requiredNumber(
        root,
        ['quantity', 'balance', 'stock', 'quantidade'],
        'saldo de estoque',
      ),
      reservedQuantity: pickNumber(root, ['reservedQuantity', 'reserved', 'reservado']) ?? 0,
      availableQuantity:
        pickNumber(root, ['availableQuantity', 'available', 'disponivel']) ??
        Math.max(
          0,
          requiredNumber(root, ['quantity', 'balance', 'stock', 'quantidade'], 'saldo de estoque') -
            (pickNumber(root, ['reservedQuantity', 'reserved', 'reservado']) ?? 0),
        ),
      minimumQuantity: pickNumber(root, ['minimumQuantity', 'minimumStock', 'estoqueMinimo']),
      suggestedMinimumQuantity: pickNumber(root, [
        'suggestedMinimumQuantity',
        'suggestedMinimumStock',
      ]),
      minimumStockMode: pickString(root, ['minimumStockMode']) as StockView['minimumStockMode'],
      minimumStockSource: pickString(root, [
        'minimumStockSource',
      ]) as StockView['minimumStockSource'],
      locationId: pickString(root, ['locationId']),
      locationCode: pickString(root, ['locationCode']),
      locationName: pickString(root, ['locationName']),
      locationAisle: pickString(root, ['locationAisle', 'aisle']),
      locationRack: pickString(root, ['locationRack', 'rack']),
      locationShelf: pickString(root, ['locationShelf', 'shelf']),
      locationBin: pickString(root, ['locationBin', 'bin']),
      storageType: pickString(root, ['storageType']),
    };
  });
}

export function normalizeOrders(payload: unknown): OrderView[] {
  return collectionFrom(payload).map(normalizeOrderRecord);
}

export function normalizeOrder(payload: unknown): OrderView {
  return normalizeOrderRecord(unwrapObject(payload));
}

function normalizeOrderItem(item: unknown): OrderItemView {
  const root = asRecord(item);
  const product = asRecord(root.product ?? root.produto);
  const productId =
    pickString(root, ['productId', 'produtoId']) ?? requiredString(product, ['id'], 'produto');
  return {
    productId,
    productName:
      pickString(root, ['productName', 'produtoNome']) ??
      pickString(product, ['name', 'nome']) ??
      productId,
    quantity: requiredNumber(root, ['quantity', 'quantidade'], 'quantidade do item'),
    unitPrice: pickNumber(root, ['unitPrice', 'price', 'precoUnitario']),
    lineTotal: pickNumber(root, ['lineTotal', 'total', 'valorTotal']),
  };
}

function normalizeOrderRecord(item: unknown): OrderView {
  const root = asRecord(item);
  const customer = asRecord(root.customer ?? root.cliente);
  const warehouse = asRecord(root.warehouse ?? root.deposit ?? root.deposito);
  const rawItems = Array.isArray(root.items) ? root.items : [];
  return {
    id: requiredString(root, ['id'], 'venda'),
    number:
      pickString(root, ['number', 'code', 'orderNumber', 'numero']) ??
      requiredString(root, ['id'], 'venda'),
    customerId: pickString(root, ['customerId', 'clienteId']) ?? pickString(customer, ['id']),
    customerName:
      pickString(root, ['customerName', 'clienteNome']) ?? pickString(customer, ['name', 'nome']),
    warehouseId:
      pickString(root, ['warehouseId', 'depositId', 'depositoId']) ??
      requiredString(warehouse, ['id'], 'depósito'),
    warehouseName:
      pickString(root, ['warehouseName', 'depositName']) ?? pickString(warehouse, ['name', 'nome']),
    priceListId: pickString(root, ['priceListId', 'listaPrecoId']),
    priceListName: pickString(root, ['priceListName', 'listaPrecoNome']),
    status: pickString(root, ['status', 'situacao']) ?? 'UNKNOWN',
    channel: pickString(root, ['channel', 'canal']) ?? undefined,
    fiscalStatus: pickString(root, ['fiscalStatus', 'situacaoFiscal']) ?? undefined,
    reserved: pickBoolean(root, ['reserved', 'reservado']) ?? false,
    total: pickNumber(root, ['total', 'totalAmount', 'valorTotal']),
    createdAt: pickString(root, ['createdAt', 'date', 'dataCriacao']),
    canceledAt: pickString(root, ['canceledAt', 'cancelledAt', 'canceladoEm']),
    items: rawItems.map(normalizeOrderItem),
  };
}

function normalizeCustomerRecord(item: unknown): CustomerView {
  const root = asRecord(item);
  const address = asRecord(root.address ?? root.endereco);
  const active = pickBoolean(root, ['active', 'isActive', 'ativo']);
  const rawStatus = pickString(root, ['status', 'situacao'])?.toUpperCase();
  const status =
    rawStatus === 'BLOCKED' || rawStatus === 'INACTIVE' || rawStatus === 'ACTIVE'
      ? rawStatus
      : active === false
        ? 'INACTIVE'
        : 'ACTIVE';
  const kind = pickString(root, ['kind', 'type', 'tipo'])?.toUpperCase();
  return {
    id: requiredString(root, ['id'], 'cliente'),
    code: pickString(root, ['code', 'codigo']) ?? '',
    kind: kind === 'COMPANY' ? 'COMPANY' : 'PERSON',
    name: requiredString(root, ['name', 'nome', 'fullName'], 'cliente'),
    tradeName: pickString(root, ['tradeName', 'nomeFantasia']),
    document: pickString(root, ['document', 'documentNumber', 'cpfCnpj', 'cpf', 'cnpj']),
    stateRegistration: pickString(root, ['stateRegistration', 'inscricaoEstadual']),
    municipalRegistration: pickString(root, ['municipalRegistration', 'inscricaoMunicipal']),
    taxPayerType: pickString(root, ['taxPayerType', 'tipoContribuinte']),
    contactName: pickString(root, ['contactName', 'nomeContato']),
    email: pickString(root, ['email']),
    phone: pickString(root, ['phone', 'telefone']),
    mobile: pickString(root, ['mobile', 'celular']),
    birthDate: pickString(root, ['birthDate', 'dataNascimento']),
    zipCode: pickString(root, ['zipCode', 'cep']) ?? pickString(address, ['zipCode', 'cep']),
    street:
      pickString(root, ['street', 'logradouro']) ?? pickString(address, ['street', 'logradouro']),
    number: pickString(root, ['number', 'numero']) ?? pickString(address, ['number', 'numero']),
    complement:
      pickString(root, ['complement', 'complemento']) ??
      pickString(address, ['complement', 'complemento']),
    district:
      pickString(root, ['district', 'bairro']) ?? pickString(address, ['district', 'bairro']),
    city: pickString(root, ['city', 'cidade']) ?? pickString(address, ['city', 'cidade']),
    state:
      pickString(root, ['state', 'estado', 'uf']) ?? pickString(address, ['state', 'estado', 'uf']),
    country: pickString(root, ['country', 'pais']) ?? pickString(address, ['country', 'pais']),
    creditLimit: pickNumber(root, ['creditLimit', 'limiteCredito']),
    paymentTermsDays: pickNumber(root, ['paymentTermsDays', 'prazoPagamentoDias']),
    priceListId: pickString(root, ['priceListId', 'listaPrecoId']),
    priceListName: pickString(root, ['priceListName', 'listaPrecoNome']),
    notes: pickString(root, ['notes', 'observacoes']),
    status,
    createdAt: pickString(root, ['createdAt', 'criadoEm']),
    updatedAt: pickString(root, ['updatedAt', 'atualizadoEm']),
  };
}

function normalizeProductRecord(item: unknown): ProductView {
  const root = asRecord(item);
  const active = pickBoolean(root, ['active', 'isActive', 'ativo']);
  const status = pickString(root, ['status', 'situacao'])?.toUpperCase();
  const kind = pickString(root, ['kind', 'type', 'tipo'])?.toUpperCase();
  const unit = pickString(root, ['unit', 'unidade'])?.toUpperCase();
  const validUnits = ['UN', 'PC', 'CX', 'KG', 'G', 'L', 'ML', 'M', 'M2', 'M3'] as const;
  return {
    id: requiredString(root, ['id'], 'produto'),
    kind: kind === 'SERVICE' ? 'SERVICE' : 'PRODUCT',
    name: requiredString(root, ['name', 'nome'], 'produto'),
    sku: pickString(root, ['sku', 'code', 'codigo']),
    code: pickString(root, ['code', 'codigo', 'sku']),
    barcode: pickString(root, ['barcode', 'codigoBarras']),
    description: pickString(root, ['description', 'descricao']),
    category:
      pickString(root, ['category', 'categoryName', 'categoria']) ??
      pickString(asRecord(root.category), ['name', 'nome']),
    brand: pickString(root, ['brand', 'marca']),
    unit: validUnits.includes(unit as (typeof validUnits)[number])
      ? (unit as ProductView['unit'])
      : 'UN',
    costPrice: pickNumber(root, ['costPrice', 'precoCusto']),
    price: pickNumber(root, ['price', 'salePrice', 'unitPrice', 'preco']),
    minimumPrice: pickNumber(root, ['minimumPrice', 'precoMinimo']),
    wholesalePrice: pickNumber(root, ['wholesalePrice', 'precoAtacado']),
    maxDiscountPercent: pickNumber(root, ['maxDiscountPercent', 'descontoMaximo']),
    markupPercent: pickNumber(root, ['markupPercent', 'markup']),
    wholesaleMarkupPercent: pickNumber(root, ['wholesaleMarkupPercent', 'markupAtacado']),
    trackStock: pickBoolean(root, ['trackStock', 'controlaEstoque']) ?? kind !== 'SERVICE',
    minimumStockMode:
      pickString(root, ['minimumStockMode'])?.toUpperCase() === 'MANUAL' ? 'MANUAL' : 'AUTOMATIC',
    coverageDays: pickNumber(root, ['coverageDays', 'diasCobertura']),
    minimumStock: pickNumber(root, ['minimumStock', 'estoqueMinimo']),
    maximumStock: pickNumber(root, ['maximumStock', 'estoqueMaximo']),
    storageType: pickString(root, ['storageType', 'tipoEstocagem']),
    preferredLocationId: pickString(root, ['preferredLocationId']),
    suggestedMinimumStock: pickNumber(root, ['suggestedMinimumStock']),
    effectiveMinimumStock: pickNumber(root, ['effectiveMinimumStock']),
    averageDailySales: pickNumber(root, ['averageDailySales']),
    salesLookbackDays: pickNumber(root, ['salesLookbackDays']),
    minimumStockSource: pickString(root, [
      'minimumStockSource',
    ]) as ProductView['minimumStockSource'],
    ncm: pickString(root, ['ncm']),
    cest: pickString(root, ['cest']),
    originCode: pickString(root, ['originCode', 'codigoOrigem']),
    taxRate: pickNumber(root, ['taxRate', 'aliquota']),
    cfopInternal: pickString(root, ['cfopInternal']),
    cfopInterstate: pickString(root, ['cfopInterstate']),
    icmsCst: pickString(root, ['icmsCst']),
    icmsCsosn: pickString(root, ['icmsCsosn']),
    pisCst: pickString(root, ['pisCst']),
    cofinsCst: pickString(root, ['cofinsCst']),
    icmsRate: pickNumber(root, ['icmsRate']),
    pisRate: pickNumber(root, ['pisRate']),
    cofinsRate: pickNumber(root, ['cofinsRate']),
    grossWeight: pickNumber(root, ['grossWeight', 'pesoBruto']),
    netWeight: pickNumber(root, ['netWeight', 'pesoLiquido']),
    dimensionsLength: pickNumber(root, ['dimensionsLength', 'comprimento']),
    dimensionsWidth: pickNumber(root, ['dimensionsWidth', 'largura']),
    dimensionsHeight: pickNumber(root, ['dimensionsHeight', 'altura']),
    notes: pickString(root, ['notes', 'observacoes']),
    status: status === 'INACTIVE' || active === false ? 'INACTIVE' : 'ACTIVE',
    active: status !== 'INACTIVE' && active !== false,
    createdAt: pickString(root, ['createdAt', 'criadoEm']),
    updatedAt: pickString(root, ['updatedAt', 'atualizadoEm']),
  };
}

function normalizeSupplierRecord(item: unknown): SupplierView {
  const root = asRecord(item);
  const address = asRecord(root.address ?? root.endereco);
  const active = pickBoolean(root, ['active', 'isActive', 'ativo']);
  const rawStatus = pickString(root, ['status', 'situacao'])?.toUpperCase();
  const status: SupplierView['status'] =
    rawStatus === 'BLOCKED' || rawStatus === 'INACTIVE' || rawStatus === 'ACTIVE'
      ? rawStatus
      : active === false
        ? 'INACTIVE'
        : 'ACTIVE';
  const rawKind = pickString(root, ['kind', 'type', 'tipo'])?.toUpperCase();
  const rawTaxPayerType = pickString(root, ['taxPayerType', 'tipoContribuinte'])?.toUpperCase();
  const taxPayerType: SupplierView['taxPayerType'] =
    rawTaxPayerType === 'CONTRIBUTOR' ||
    rawTaxPayerType === 'EXEMPT' ||
    rawTaxPayerType === 'NON_CONTRIBUTOR'
      ? rawTaxPayerType
      : 'NON_CONTRIBUTOR';

  return {
    id: requiredString(root, ['id'], 'fornecedor'),
    code: pickString(root, ['code', 'codigo']) ?? '',
    kind: rawKind === 'PERSON' ? 'PERSON' : 'COMPANY',
    name: requiredString(root, ['name', 'nome', 'legalName', 'razaoSocial'], 'fornecedor'),
    tradeName: pickString(root, ['tradeName', 'nomeFantasia']),
    document: pickString(root, ['document', 'documentNumber', 'cpfCnpj', 'cpf', 'cnpj']),
    stateRegistration: pickString(root, ['stateRegistration', 'inscricaoEstadual']),
    municipalRegistration: pickString(root, ['municipalRegistration', 'inscricaoMunicipal']),
    taxPayerType,
    contactName: pickString(root, ['contactName', 'nomeContato']),
    email: pickString(root, ['email']),
    phone: pickString(root, ['phone', 'telefone']),
    mobile: pickString(root, ['mobile', 'celular']),
    zipCode: pickString(root, ['zipCode', 'cep']) ?? pickString(address, ['zipCode', 'cep']),
    street:
      pickString(root, ['street', 'logradouro']) ?? pickString(address, ['street', 'logradouro']),
    number: pickString(root, ['number', 'numero']) ?? pickString(address, ['number', 'numero']),
    complement:
      pickString(root, ['complement', 'complemento']) ??
      pickString(address, ['complement', 'complemento']),
    district:
      pickString(root, ['district', 'bairro']) ?? pickString(address, ['district', 'bairro']),
    city: pickString(root, ['city', 'cidade']) ?? pickString(address, ['city', 'cidade']),
    state:
      pickString(root, ['state', 'estado', 'uf']) ?? pickString(address, ['state', 'estado', 'uf']),
    country: pickString(root, ['country', 'pais']) ?? pickString(address, ['country', 'pais']),
    notes: pickString(root, ['notes', 'observacoes']),
    status,
    createdAt: pickString(root, ['createdAt', 'criadoEm']),
    updatedAt: pickString(root, ['updatedAt', 'atualizadoEm']),
  };
}

function normalizePurchaseOrderItem(item: unknown): PurchaseOrderItemView {
  const root = asRecord(item);
  const product = asRecord(root.product ?? root.produto);
  const productId =
    pickString(root, ['productId', 'produtoId']) ?? requiredString(product, ['id'], 'produto');
  const quantity = requiredNumber(root, ['quantity', 'quantidade'], 'quantidade do item');
  const unitCost = requiredNumber(
    root,
    ['unitCost', 'cost', 'purchasePrice', 'custoUnitario'],
    'custo unitário do item',
  );

  return {
    id: pickString(root, ['id']),
    productId,
    productName:
      pickString(root, ['productName', 'produtoNome']) ?? pickString(product, ['name', 'nome']),
    productSku:
      pickString(root, ['productSku', 'sku']) ?? pickString(product, ['sku', 'code', 'codigo']),
    quantity,
    unitCost,
    lineTotal: pickNumber(root, ['lineTotal', 'total', 'valorTotal']) ?? quantity * unitCost,
    lotCode: pickString(root, ['lotCode', 'lote']),
    expiresOn: pickString(root, ['expiresOn', 'validade']),
  };
}

function normalizePurchaseOrderRecord(item: unknown): PurchaseOrderView {
  const root = asRecord(item);
  const supplier = asRecord(root.supplier ?? root.fornecedor);
  const warehouse = asRecord(root.warehouse ?? root.deposit ?? root.deposito);
  const rawItems = Array.isArray(root.items) ? root.items : [];
  const items = rawItems.map(normalizePurchaseOrderItem);
  const rawStatus = pickString(root, ['status', 'situacao'])?.toUpperCase();
  const status: PurchaseOrderView['status'] =
    rawStatus === 'APPROVED' || rawStatus === 'RECEIVED' || rawStatus === 'CANCELED'
      ? rawStatus
      : rawStatus === 'CANCELLED'
        ? 'CANCELED'
        : 'DRAFT';

  return {
    id: requiredString(root, ['id'], 'pedido de compra'),
    number:
      pickString(root, ['number', 'code', 'orderNumber', 'numero']) ??
      requiredString(root, ['id'], 'pedido de compra'),
    supplierId:
      pickString(root, ['supplierId', 'fornecedorId']) ??
      requiredString(supplier, ['id'], 'fornecedor'),
    supplierName:
      pickString(root, ['supplierName', 'fornecedorNome']) ??
      pickString(supplier, ['name', 'nome']),
    warehouseId:
      pickString(root, ['warehouseId', 'depositId', 'depositoId']) ??
      requiredString(warehouse, ['id'], 'depósito'),
    warehouseName:
      pickString(root, ['warehouseName', 'depositName', 'depositoNome']) ??
      pickString(warehouse, ['name', 'nome']),
    status,
    total:
      pickNumber(root, ['total', 'totalAmount', 'valorTotal']) ??
      items.reduce((sum, orderItem) => sum + orderItem.lineTotal, 0),
    notes: pickString(root, ['notes', 'observacoes']),
    nfeAccessKey: pickString(root, ['nfeAccessKey', 'chaveNfe']),
    nfeNumber: pickString(root, ['nfeNumber', 'numeroNfe']),
    nfeSeries: pickString(root, ['nfeSeries', 'serieNfe']),
    nfeIssuedAt: pickString(root, ['nfeIssuedAt', 'emissaoNfe']),
    createdAt: pickString(root, ['createdAt', 'criadoEm']),
    updatedAt: pickString(root, ['updatedAt', 'atualizadoEm']),
    approvedAt: pickString(root, ['approvedAt', 'aprovadoEm']),
    receivedAt: pickString(root, ['receivedAt', 'recebidoEm']),
    canceledAt: pickString(root, ['canceledAt', 'cancelledAt', 'canceladoEm']),
    idempotent: pickBoolean(root, ['idempotent', 'idempotente']),
    items,
  };
}

export function normalizePriceLists(payload: unknown): PriceListView[] {
  return collectionFrom(payload).map(normalizePriceListRecord);
}

export function normalizePriceList(payload: unknown): PriceListView {
  return normalizePriceListRecord(unwrapEntity(payload, ['priceList', 'listaPreco']));
}

export function normalizeTransfers(payload: unknown): InventoryTransferView[] {
  return collectionFrom(payload).map(normalizeTransferRecord);
}

export function normalizeTransfer(payload: unknown): InventoryTransferView {
  return normalizeTransferRecord(unwrapEntity(payload, ['transfer', 'transferencia']));
}

export function normalizeSalesReturns(payload: unknown): SalesReturnView[] {
  return collectionFrom(payload).map(normalizeSalesReturnRecord);
}

export function normalizeSalesReturn(payload: unknown): SalesReturnView {
  return normalizeSalesReturnRecord(unwrapEntity(payload, ['salesReturn', 'devolucao']));
}

export function normalizePurchaseReturns(payload: unknown): PurchaseReturnView[] {
  return collectionFrom(payload).map(normalizePurchaseReturnRecord);
}

export function normalizePurchaseReturn(payload: unknown): PurchaseReturnView {
  return normalizePurchaseReturnRecord(
    unwrapEntity(payload, ['purchaseReturn', 'devolucaoCompra']),
  );
}

export function normalizeLocations(payload: unknown): WarehouseLocationView[] {
  return collectionFrom(payload).map((item) => {
    const root = asRecord(item);
    const warehouse = asRecord(root.warehouse ?? root.deposito);
    return {
      id: requiredString(root, ['id'], 'localização'),
      warehouseId:
        pickString(root, ['warehouseId', 'depositoId']) ??
        requiredString(warehouse, ['id'], 'depósito'),
      warehouseName:
        pickString(root, ['warehouseName']) ?? pickString(warehouse, ['name', 'nome']) ?? '',
      code: requiredString(root, ['code', 'codigo'], 'localização'),
      name: requiredString(root, ['name', 'nome'], 'localização'),
      storageType: pickString(root, ['storageType']) ?? 'GENERAL',
      occupancyMode:
        pickString(root, ['occupancyMode'])?.toUpperCase() === 'EXCLUSIVE' ? 'EXCLUSIVE' : 'SHARED',
      capacityQuantity: pickNumber(root, ['capacityQuantity', 'capacidade']),
      occupiedQuantity: pickNumber(root, ['occupiedQuantity']) ?? 0,
      remainingQuantity: pickNumber(root, ['remainingQuantity']),
      occupantCount: pickNumber(root, ['occupantCount']) ?? 0,
      empty: pickBoolean(root, ['empty']) ?? (pickNumber(root, ['occupiedQuantity']) ?? 0) <= 0,
      occupants: (Array.isArray(root.occupants) ? root.occupants : []).map((occupant) => {
        const row = asRecord(occupant);
        return {
          productId: pickString(row, ['productId']) ?? '',
          productName: pickString(row, ['productName', 'name']) ?? '',
          sku: pickString(row, ['sku']),
          quantity: pickNumber(row, ['quantity']) ?? 0,
        };
      }),
      aisle: pickString(root, ['aisle', 'corredor']),
      rack: pickString(root, ['rack', 'estante']),
      shelf: pickString(root, ['shelf', 'prateleira']),
      bin: pickString(root, ['bin', 'binEndereco']),
      isDefault: pickBoolean(root, ['isDefault', 'padrao']) ?? false,
      active: pickBoolean(root, ['active', 'ativo']) ?? true,
    };
  });
}

export function normalizeNfePreview(payload: unknown): NfePreviewView {
  const root = unwrapObject(payload);
  const supplier = asRecord(root.supplier ?? root.fornecedor);
  const items: NfePreviewItemView[] = (Array.isArray(root.items) ? root.items : []).map((item) => {
    const row = asRecord(item);
    const match = pickString(row, ['match'])?.toUpperCase();
    return {
      itemNumber: pickNumber(row, ['itemNumber', 'nItem']) ?? 0,
      sku: pickString(row, ['sku', 'code', 'cProd']) ?? '',
      barcode: pickString(row, ['barcode', 'cEAN']),
      name: requiredString(row, ['name', 'xProd'], 'item da NF-e'),
      ncm: pickString(row, ['ncm']),
      unit: pickString(row, ['unit', 'uCom']) ?? 'UN',
      quantity: requiredNumber(row, ['quantity', 'qCom'], 'quantidade da NF-e'),
      unitCost: requiredNumber(row, ['unitCost', 'vUnCom'], 'custo da NF-e'),
      lineTotal: pickNumber(row, ['lineTotal', 'vProd']) ?? 0,
      match: match === 'SKU' || match === 'BARCODE' ? match : 'NONE',
      productId: pickString(row, ['productId']),
      productName: pickString(row, ['productName']),
    };
  });
  return {
    accessKey: requiredString(root, ['accessKey', 'chave'], 'chave da NF-e'),
    number: pickString(root, ['number', 'nNF']) ?? '',
    series: pickString(root, ['series', 'serie']) ?? '',
    issuedAt: pickString(root, ['issuedAt', 'dhEmi']),
    supplier: {
      document: pickString(supplier, ['document', 'cnpj']) ?? '',
      name: pickString(supplier, ['name', 'xNome']) ?? '',
      stateRegistration: pickString(supplier, ['stateRegistration']),
      matched: pickBoolean(supplier, ['matched']) ?? false,
      supplierId: pickString(supplier, ['supplierId']),
      supplierName: pickString(supplier, ['supplierName']),
    },
    alreadyImported: pickBoolean(root, ['alreadyImported']) ?? false,
    existingPurchaseOrderId: pickString(root, ['existingPurchaseOrderId']),
    items,
    unmatchedCount:
      pickNumber(root, ['unmatchedCount']) ?? items.filter((item) => !item.productId).length,
  };
}

function normalizePriceListItem(item: unknown): PriceListItemView {
  const root = asRecord(item);
  const product = asRecord(root.product ?? root.produto);
  const productId =
    pickString(root, ['productId', 'produtoId']) ?? requiredString(product, ['id'], 'produto');
  return {
    id: pickString(root, ['id']),
    productId,
    productName:
      pickString(root, ['productName', 'produtoNome']) ?? pickString(product, ['name', 'nome']),
    sku: pickString(root, ['sku', 'productSku']) ?? pickString(product, ['sku', 'code', 'codigo']),
    price: requiredNumber(root, ['price', 'unitPrice', 'preco'], 'preço do item'),
  };
}

function normalizePriceListRecord(item: unknown): PriceListView {
  const root = asRecord(item);
  const rawKind = pickString(root, ['kind', 'tipo'])?.toUpperCase();
  const kind: PriceListKind =
    rawKind === 'WHOLESALE' || rawKind === 'PROMOTIONAL' ? rawKind : 'RETAIL';
  const rawStatus = pickString(root, ['status', 'situacao'])?.toUpperCase();
  return {
    id: requiredString(root, ['id'], 'lista de preço'),
    code: pickString(root, ['code', 'codigo']) ?? '',
    name: requiredString(root, ['name', 'nome'], 'lista de preço'),
    kind,
    validFrom: pickString(root, ['validFrom', 'vigenciaInicio']),
    validTo: pickString(root, ['validTo', 'vigenciaFim']),
    isDefault: pickBoolean(root, ['isDefault', 'padrao']) ?? false,
    maxDiscountPercent: pickNumber(root, ['maxDiscountPercent', 'descontoMaximo']),
    markupPercent: pickNumber(root, ['markupPercent', 'markup']),
    status: rawStatus === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
    createdAt: pickString(root, ['createdAt', 'criadoEm']),
    updatedAt: pickString(root, ['updatedAt', 'atualizadoEm']),
    items: Array.isArray(root.items) ? root.items.map(normalizePriceListItem) : [],
  };
}

function normalizeTransferItem(item: unknown): InventoryTransferItemView {
  const root = asRecord(item);
  const product = asRecord(root.product ?? root.produto);
  const productId =
    pickString(root, ['productId', 'produtoId']) ?? requiredString(product, ['id'], 'produto');
  return {
    id: pickString(root, ['id']),
    productId,
    productName:
      pickString(root, ['productName', 'produtoNome']) ?? pickString(product, ['name', 'nome']),
    sku: pickString(root, ['sku', 'productSku']) ?? pickString(product, ['sku']),
    quantity: requiredNumber(root, ['quantity', 'quantidade'], 'quantidade do item'),
  };
}

function normalizeTransferRecord(item: unknown): InventoryTransferView {
  const root = asRecord(item);
  const fromWarehouse = asRecord(root.fromWarehouse ?? root.depositoOrigem);
  const toWarehouse = asRecord(root.toWarehouse ?? root.depositoDestino);
  const rawStatus = pickString(root, ['status', 'situacao'])?.toUpperCase();
  const status: InventoryTransferStatus =
    rawStatus === 'COMPLETED' || rawStatus === 'CANCELED' || rawStatus === 'CANCELLED'
      ? rawStatus === 'CANCELLED'
        ? 'CANCELED'
        : rawStatus
      : 'DRAFT';
  return {
    id: requiredString(root, ['id'], 'transferência'),
    number:
      pickString(root, ['number', 'code', 'numero']) ??
      requiredString(root, ['id'], 'transferência'),
    fromWarehouseId:
      pickString(root, ['fromWarehouseId', 'origemId']) ??
      requiredString(fromWarehouse, ['id'], 'depósito de origem'),
    fromWarehouseName:
      pickString(root, ['fromWarehouseName', 'origemNome']) ??
      pickString(fromWarehouse, ['name', 'nome']),
    toWarehouseId:
      pickString(root, ['toWarehouseId', 'destinoId']) ??
      requiredString(toWarehouse, ['id'], 'depósito de destino'),
    toWarehouseName:
      pickString(root, ['toWarehouseName', 'destinoNome']) ??
      pickString(toWarehouse, ['name', 'nome']),
    status,
    notes: pickString(root, ['notes', 'observacoes']),
    createdAt: pickString(root, ['createdAt', 'criadoEm']),
    completedAt: pickString(root, ['completedAt', 'concluidoEm']),
    canceledAt: pickString(root, ['canceledAt', 'cancelledAt', 'canceladoEm']),
    items: Array.isArray(root.items) ? root.items.map(normalizeTransferItem) : [],
  };
}

function normalizeSalesReturnItem(item: unknown): SalesReturnItemView {
  const root = asRecord(item);
  const product = asRecord(root.product ?? root.produto);
  const productId =
    pickString(root, ['productId', 'produtoId']) ?? requiredString(product, ['id'], 'produto');
  const quantity = requiredNumber(root, ['quantity', 'quantidade'], 'quantidade do item');
  const unitPrice = requiredNumber(root, ['unitPrice', 'price', 'precoUnitario'], 'preço unitário');
  return {
    id: pickString(root, ['id']),
    productId,
    productName:
      pickString(root, ['productName', 'produtoNome']) ?? pickString(product, ['name', 'nome']),
    sku: pickString(root, ['sku']) ?? pickString(product, ['sku']),
    quantity,
    unitPrice,
    lineTotal: pickNumber(root, ['lineTotal', 'total']) ?? quantity * unitPrice,
  };
}

function normalizeSalesReturnRecord(item: unknown): SalesReturnView {
  const root = asRecord(item);
  const warehouse = asRecord(root.warehouse ?? root.deposito);
  const rawStatus = pickString(root, ['status', 'situacao'])?.toUpperCase();
  const status: DocumentStatus =
    rawStatus === 'CONFIRMED' || rawStatus === 'CANCELED' || rawStatus === 'CANCELLED'
      ? rawStatus === 'CANCELLED'
        ? 'CANCELED'
        : rawStatus
      : 'DRAFT';
  return {
    id: requiredString(root, ['id'], 'devolução de venda'),
    number:
      pickString(root, ['number', 'code', 'numero']) ??
      requiredString(root, ['id'], 'devolução de venda'),
    kind: 'SALE',
    salesOrderId: requiredString(root, ['salesOrderId', 'orderId', 'vendaId'], 'venda'),
    warehouseId:
      pickString(root, ['warehouseId', 'depositoId']) ??
      requiredString(warehouse, ['id'], 'depósito'),
    warehouseName:
      pickString(root, ['warehouseName', 'depositoNome']) ??
      pickString(warehouse, ['name', 'nome']),
    status,
    total: pickNumber(root, ['total', 'valorTotal']) ?? 0,
    notes: pickString(root, ['notes', 'observacoes']),
    createdAt: pickString(root, ['createdAt', 'criadoEm']),
    confirmedAt: pickString(root, ['confirmedAt', 'confirmadoEm']),
    canceledAt: pickString(root, ['canceledAt', 'cancelledAt', 'canceladoEm']),
    items: Array.isArray(root.items) ? root.items.map(normalizeSalesReturnItem) : [],
  };
}

function normalizePurchaseReturnItem(item: unknown): PurchaseReturnItemView {
  const root = asRecord(item);
  const product = asRecord(root.product ?? root.produto);
  const productId =
    pickString(root, ['productId', 'produtoId']) ?? requiredString(product, ['id'], 'produto');
  const quantity = requiredNumber(root, ['quantity', 'quantidade'], 'quantidade do item');
  const unitCost = requiredNumber(root, ['unitCost', 'cost', 'custoUnitario'], 'custo unitário');
  return {
    id: pickString(root, ['id']),
    productId,
    productName:
      pickString(root, ['productName', 'produtoNome']) ?? pickString(product, ['name', 'nome']),
    sku: pickString(root, ['sku']) ?? pickString(product, ['sku']),
    quantity,
    unitCost,
    lineTotal: pickNumber(root, ['lineTotal', 'total']) ?? quantity * unitCost,
  };
}

function normalizePurchaseReturnRecord(item: unknown): PurchaseReturnView {
  const root = asRecord(item);
  const warehouse = asRecord(root.warehouse ?? root.deposito);
  const rawStatus = pickString(root, ['status', 'situacao'])?.toUpperCase();
  const status: DocumentStatus =
    rawStatus === 'CONFIRMED' || rawStatus === 'CANCELED' || rawStatus === 'CANCELLED'
      ? rawStatus === 'CANCELLED'
        ? 'CANCELED'
        : rawStatus
      : 'DRAFT';
  return {
    id: requiredString(root, ['id'], 'devolução de compra'),
    number:
      pickString(root, ['number', 'code', 'numero']) ??
      requiredString(root, ['id'], 'devolução de compra'),
    kind: 'PURCHASE',
    purchaseOrderId: requiredString(
      root,
      ['purchaseOrderId', 'orderId', 'compraId'],
      'pedido de compra',
    ),
    warehouseId:
      pickString(root, ['warehouseId', 'depositoId']) ??
      requiredString(warehouse, ['id'], 'depósito'),
    warehouseName:
      pickString(root, ['warehouseName', 'depositoNome']) ??
      pickString(warehouse, ['name', 'nome']),
    status,
    total: pickNumber(root, ['total', 'valorTotal']) ?? 0,
    notes: pickString(root, ['notes', 'observacoes']),
    createdAt: pickString(root, ['createdAt', 'criadoEm']),
    confirmedAt: pickString(root, ['confirmedAt', 'confirmadoEm']),
    canceledAt: pickString(root, ['canceledAt', 'cancelledAt', 'canceladoEm']),
    items: Array.isArray(root.items) ? root.items.map(normalizePurchaseReturnItem) : [],
  };
}

async function readJson(response: Response): Promise<unknown> {
  if (response.status === 204) return null;
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new ApiError('A resposta veio incompleta. Tente de novo.', 502);
  }
}

function collectionFromNested(value: object): unknown[] | null {
  const record = value as JsonRecord;
  for (const key of ['items', 'content', 'results']) {
    if (Array.isArray(record[key])) return record[key] as unknown[];
  }
  return null;
}

function unwrapObject(payload: unknown): JsonRecord {
  const root = asRecord(payload);
  const data = asRecord(root.data);
  return Object.keys(data).length ? data : root;
}

function unwrapEntity(payload: unknown, keys: string[]): JsonRecord {
  const root = unwrapObject(payload);
  for (const key of keys) {
    const nested = asRecord(root[key]);
    if (Object.keys(nested).length) return nested;
  }
  return root;
}

function asRecord(value: unknown): JsonRecord {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as JsonRecord)
    : {};
}

function pickString(record: JsonRecord, keys: string[]): string | null {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value;
  }
  return null;
}

function pickNumber(record: JsonRecord, keys: string[]): number | null {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string' && value.trim()) {
      const parsed = Number(value);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return null;
}

function pickBoolean(record: JsonRecord, keys: string[]): boolean | null {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'boolean') return value;
  }
  return null;
}

function requiredString(record: JsonRecord, keys: string[], entity: string): string {
  const value = pickString(record, keys);
  if (value) return value;
  throw new ApiError(`${entity} veio sem identificação.`, 502);
}

function requiredNumber(record: JsonRecord, keys: string[], field: string): number {
  const value = pickNumber(record, keys);
  if (value !== null) return value;
  throw new ApiError(`${field} veio inválido.`, 502);
}
