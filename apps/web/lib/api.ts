import {
  customerSchema,
  productSchema,
  purchaseOrderSchema,
  salesOrderSchema,
  supplierSchema,
  type Customer,
  type Product,
  type PurchaseOrder,
  type SalesOrder,
  type Supplier,
} from '@kommex/contracts';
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
  OrderView,
  PriceListItemView,
  PriceListKind,
  PriceListView,
  ProductView,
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

function readContract<T>(
  schema: {
    passthrough: () => {
      safeParse: (value: unknown) => { success: true; data: T } | { success: false; error?: { issues?: unknown } };
    };
  },
  payload: unknown,
  label: string,
): T & Record<string, unknown> {
  const parsed = schema.passthrough().safeParse(unwrapObject(payload));
  if (!parsed.success) {
    const issues = parsed.error?.issues;
    throw new ApiError(
      `A resposta de ${label} não segue o contrato.`,
      502,
      'CONTRACT',
      issues ? JSON.stringify(issues, null, 2) : `A resposta de ${label} não segue o contrato.`,
    );
  }
  return parsed.data as T & Record<string, unknown>;
}

function contractNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export class ApiError extends Error {
  readonly detail: string | null;

  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: string,
    detail: string | null = null,
  ) {
    super(message);
    this.name = 'ApiError';
    this.detail = detail;
  }
}

const PROBLEM_MESSAGES: Record<string, string> = {
  CREDIT_BLOCKED: 'Limite de crédito insuficiente para esta venda.',
  CUSTOMER_BLOCKED: 'Cliente inativo ou bloqueado. A venda não pode seguir.',
  DISCOUNT_UNAUTHORIZED: 'Desconto acima do permitido. Um administrador precisa autorizar.',
  INSUFFICIENT_STOCK: 'Estoque insuficiente para esta operação.',
  FORBIDDEN: 'Você não tem permissão para esta operação.',
  PRODUCT_IN_USE:
    'Este produto já entrou em venda, compra, estoque, nota ou anúncio. Para tirá-lo de circulação, edite e marque fora de venda.',
  ROLE_PROTECTED: 'A função de proprietário fica protegida para a empresa não perder o acesso.',
  ROLE_IN_USE: 'Há pessoas nesta função. Mude o papel delas antes de desativar ou excluir.',
  ROLE_NAME_TAKEN: 'Já existe uma função com esse nome.',
  ROLE_NOT_FOUND: 'Função não encontrada.',
  USER_EXISTS: 'Já existe um acesso com este e-mail.',
  ROLE_INACTIVE: 'Função inativa não pode ser atribuída.',
  PAYMENT_SHORT: 'O pagamento não cobre o total da venda.',
  PAYMENT_EXCEEDS: 'O troco só pode sair do dinheiro.',
  CASH_SESSION_REQUIRED: 'Abra o caixa antes de vender no balcão.',
  CASH_SESSION_CLOSED: 'O caixa não está aberto.',
  FISCAL_DATA_MISSING: 'Faltam dados fiscais da empresa, da filial ou do produto.',
  FISCAL_PROVIDER_NOT_CONFIGURED: 'Documento na fila. O provedor fiscal ainda não está configurado.',
  FISCAL_CERTIFICATE_REQUIRED: 'Envie o certificado A1 em Empresa. A nota é assinada com ele e enviada à SEFAZ.',
  LOGIN_THROTTLED: 'Muitas tentativas de entrada. Espere 15 minutos e tente de novo.',
  STORE_OPENING: 'A loja ainda está atualizando os dados da nuvem.',
  STORE_MAINTENANCE: 'Sistema em manutenção.',
  STORE_CONSULT: 'Esta instalação está somente para consulta.',
  BACKUP_NEWER: 'Este backup é de uma versão mais nova. Atualize o Kommex antes de importar.',
  BACKUP_CONFIRM: 'A confirmação não confere.',
  BACKUP_OWNER: 'Só o proprietário importa um backup.',
  FISCAL_ALREADY_AUTHORIZED: 'Cancele o documento fiscal autorizado antes de cancelar a venda.',
  TITLE_SETTLED: 'Há recebimento baixado neste pedido. Estorne o título antes de cancelar.',
  CUSTOMER_REQUIRED: 'Venda a prazo precisa de um cliente.',
  UPDATE_NOT_AVAILABLE: 'Este Kommex já está na versão lançada.',
  UPDATER_MISSING: 'Esta instalação não tem o atualizador.',
  UPDATE_IN_PROGRESS: 'A atualização já está em andamento.',
  UPDATE_REJECTED: 'O atualizador não aceitou esta versão.',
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

export async function apiFetch<T = unknown>(
  path: string,
  init?: RequestInit,
  options?: { skipInvalidate?: boolean; fresh?: boolean },
): Promise<T> {
  const normalized = path.replace(/^\/+/, '');
  const method = (init?.method ?? 'GET').toUpperCase();
  if ((method === 'GET' || method === 'HEAD') && !options?.fresh) {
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
  if (!options?.skipInvalidate) invalidateResourceTag(tagOfPath(normalized));
  return payload;
}

const REQUEST_TIMEOUT_MS = 30_000;

function requestSignal(init?: RequestInit): AbortSignal {
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  return init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
}

function networkError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
    return new ApiError('A consulta demorou demais. Tente novamente.', 408, 'TIMEOUT');
  }
  return new ApiError('Sem conexão com o servidor.', 0, 'NETWORK');
}

let sessionRejected = false;

async function performApiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/backend/${path}`, {
      ...init,
      signal: requestSignal(init),
      headers: {
        Accept: 'application/json',
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
        ...init?.headers,
      },
    });
  } catch (error) {
    throw networkError(error);
  }

  const payload = await readJson(response);
  if (response.status === 401 && typeof window !== 'undefined' && !sessionRejected) {
    sessionRejected = true;
    window.dispatchEvent(new Event('kommex-unauthorized'));
  }
  if (response.ok) sessionRejected = false;
  if (!response.ok) throw httpError(payload, response.status);

  return payload as T;
}

const FISCAL_FIELD_LABELS: Record<string, string> = {
  'organization.document': 'CNPJ da empresa',
  'branch.state': 'UF da filial',
  'branch.city': 'cidade da filial',
  'customer.document': 'CPF ou CNPJ do cliente',
};

export function fiscalDataMessage(payload: unknown): string {
  const detail = pickString(asRecord(payload), ['detail', 'message']) ?? '';
  const names = [...detail.matchAll(/organization\.document|branch\.state|branch\.city|customer\.document|items\.\d+\.(?:ncm|cfop)/g)]
    .map((match) => {
      const token = match[0];
      if (token.endsWith('.ncm')) return 'NCM do produto';
      if (token.endsWith('.cfop')) return 'CFOP do produto';
      return FISCAL_FIELD_LABELS[token] ?? token;
    });
  const unique = [...new Set(names)];
  if (!unique.length) {
    if (detail && !detail.startsWith('Fiscal data missing')) return detail;
    return PROBLEM_MESSAGES.FISCAL_DATA_MISSING!;
  }
  return `Faltam dados fiscais: ${unique.join(', ')}.`;
}

export function readApiMessage(payload: unknown): string {
  return httpError(payload, statusOf(payload)).message;
}

export function httpError(payload: unknown, status = statusOf(payload)): ApiError {
  const code = readApiErrorCode(payload);
  const text = problemText(payload, code);
  const detail = complexProblem(payload, status, code) ? technicalProblem(payload, status, code) : null;
  return new ApiError(text, status, code, detail);
}

function statusOf(payload: unknown): number {
  const status = asRecord(payload).status;
  return typeof status === 'number' && Number.isFinite(status) ? status : 400;
}

function problemText(payload: unknown, code: string | undefined): string {
  if (code === 'FISCAL_DATA_MISSING') return fiscalDataMessage(payload);
  if (code && PROBLEM_MESSAGES[code]) return PROBLEM_MESSAGES[code];
  const record = asRecord(payload);
  const fields = formatFieldErrors(record.errors);
  if (fields) return fields;
  const message = pickString(record, ['message', 'error', 'detail', 'title']);
  if (!message) return 'Não foi possível concluir a operação.';
  return KNOWN_PROBLEMS[message] ?? (plainPortuguese(message) ? message : 'Não foi possível concluir a operação.');
}

function complexProblem(payload: unknown, status: number, code: string | undefined): boolean {
  if (status >= 500 || code === 'CONTRACT') return true;
  if (status === 0 || status === 401 || status === 403 || status === 404 || status === 408) return false;
  const record = asRecord(payload);
  if (formatFieldErrors(record.errors)) return false;
  if (code && (PROBLEM_MESSAGES[code] || code === 'FISCAL_DATA_MISSING')) return false;
  if (status === 400 || status === 409 || status === 422) {
    const message = pickString(record, ['message', 'error', 'detail', 'title']);
    return Boolean(message && !KNOWN_PROBLEMS[message] && !plainPortuguese(message));
  }
  const message = pickString(record, ['message', 'error', 'detail', 'title']);
  return Boolean(message && !plainPortuguese(message));
}

function technicalProblem(payload: unknown, status: number, code: string | undefined): string {
  const record = asRecord(payload);
  const message = pickString(record, ['message', 'error', 'detail', 'title']);
  const lines = [`HTTP ${status}`];
  if (code) lines.push(`Código: ${code}`);
  if (message) lines.push(`Mensagem: ${message}`);
  if (payload && typeof payload === 'object') {
    try {
      lines.push('', JSON.stringify(payload, null, 2));
    } catch {
      lines.push('', String(payload));
    }
  }
  return lines.join('\n');
}

function plainPortuguese(message: string): boolean {
  if (!message.trim() || message.includes('\n')) return false;
  if (/[áàâãéêíóôõúç]/i.test(message)) return true;
  return /\b(não|nao|senha|campo|estoque|venda|cliente|caixa|nota|produto|permiss|invalido|informe|confira|tente|impressora|deposito|usuario|função|funcao)\b/i.test(
    message,
  );
}

const KNOWN_PROBLEMS: Record<string, string> = {
  'One or more fields are invalid': 'Um ou mais campos estão inválidos.',
  'Validation failed': 'Há campo inválido.',
  'Invalid credentials': 'E-mail ou senha não conferem. Confira a organização, o e-mail e a senha.',
  'Invalid or expired access token': 'A sessão é inválida ou expirou. Entre de novo.',
  'Bearer token required': 'É preciso entrar para continuar.',
  'An unexpected error occurred': 'Ocorreu um erro inesperado. Tente de novo.',
  'Internal Server Error': 'Erro interno do servidor. Tente de novo.',
  'A record with the same unique value already exists': 'Já existe um registro com esse mesmo valor.',
  Conflict: 'Já existe um registro com esse mesmo valor.',
  Unauthorized: 'Acesso não autorizado. Confira o e-mail e a senha.',
  Forbidden: 'Você não tem permissão para esta operação.',
  'Bad Request': 'Há campo inválido na requisição.',
  'Not Found': 'Registro não encontrado.',
  'Title not found': 'Título não encontrado.',
};

const FIELD_LABELS: Record<string, string> = {
  email: 'E-mail',
  password: 'Senha',
  organizationSlug: 'Organização',
  name: 'Nome',
  document: 'CPF ou CNPJ',
  phone: 'Telefone',
  mobile: 'Celular',
  quantity: 'Quantidade',
  unitPrice: 'Preço',
  unitCost: 'Custo',
  price: 'Preço',
  sku: 'SKU',
  barcode: 'Código de barras',
  ncm: 'NCM',
  cfop: 'CFOP',
  warehouseId: 'Depósito',
  customerId: 'Cliente',
  supplierId: 'Fornecedor',
  productId: 'Produto',
  notes: 'Observação',
  discountPercent: 'Desconto',
  amount: 'Valor',
  openingAmount: 'Fundo de troco',
  code: 'Código',
  zipCode: 'CEP',
  street: 'Rua',
  number: 'Número',
  city: 'Cidade',
  state: 'UF',
  district: 'Bairro',
  complement: 'Complemento',
  birthDate: 'Data de nascimento',
  commissionPercent: 'Comissão',
  roleId: 'Função',
  description: 'Descrição',
  category: 'Categoria',
  brand: 'Marca',
  minimumStock: 'Estoque mínimo',
  maximumStock: 'Estoque máximo',
  costPrice: 'Preço de custo',
  minimumPrice: 'Preço mínimo',
  wholesalePrice: 'Preço de atacado',
  maxDiscountPercent: 'Desconto máximo',
  items: 'Itens',
  request: 'Requisição',
  xml: 'XML',
  countedQuantity: 'Quantidade contada',
  authorizationCode: 'Código de autorização',
};

function formatFieldErrors(value: unknown): string | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const lines = Object.entries(value).flatMap(([path, raw]) => {
    const reasons = (Array.isArray(raw) ? raw : [raw]).filter(
      (item): item is string => typeof item === 'string' && item.trim().length > 0,
    );
    if (!reasons.length) return [];
    const label = fieldLabel(path);
    const text = reasons.map((reason) => reasonFor(path, reason)).join('; ');
    return [`${label}: ${text}.`];
  });
  return lines.length ? lines.join(' ') : null;
}

function fieldLabel(path: string): string {
  const parts = path.split('.').filter(Boolean);
  const itemIndex = parts.find((part) => /^\d+$/.test(part));
  const leaf = [...parts].reverse().find((part) => !/^\d+$/.test(part)) ?? 'request';
  const label = FIELD_LABELS[leaf] ?? leaf;
  return itemIndex == null ? label : `${label} do item ${Number(itemIndex) + 1}`;
}

function reasonFor(path: string, message: string): string {
  if (
    path.endsWith('organizationSlug') &&
    (message === 'Invalid' || message.startsWith('Invalid'))
  ) {
    return 'use letras minúsculas, números e hífen, como kommex';
  }
  return translateIssue(message);
}

function translateIssue(message: string): string {
  const exact: Record<string, string> = {
    Required: 'preencha este campo',
    Invalid: 'o valor não está no formato esperado',
    'Invalid email': 'o e-mail está em formato inválido',
    'Invalid uuid': 'o identificador está inválido',
    'Invalid date': 'a data está inválida',
    'Invalid url': 'o endereço está inválido',
  };
  if (exact[message]) return exact[message];
  const atLeast = message.match(/^String must contain at least (\d+) character\(s\)$/);
  if (atLeast) return `informe pelo menos ${atLeast[1]} caracteres`;
  const atMost = message.match(/^String must contain at most (\d+) character\(s\)$/);
  if (atMost) return `use no máximo ${atMost[1]} caracteres`;
  const min = message.match(/^Number must be greater than or equal to (.+)$/);
  if (min) return `o valor mínimo é ${min[1]}`;
  const max = message.match(/^Number must be less than or equal to (.+)$/);
  if (max) return `o valor máximo é ${max[1]}`;
  const greater = message.match(/^Number must be greater than (.+)$/);
  if (greater) return `o valor precisa ser maior que ${greater[1]}`;
  const less = message.match(/^Number must be less than (.+)$/);
  if (less) return `o valor precisa ser menor que ${less[1]}`;
  const expected = message.match(/^Expected (.+), received (.+)$/);
  if (expected) return `era esperado ${typeLabel(expected[1] ?? '')}, mas veio ${typeLabel(expected[2] ?? '')}`;
  const arrayMin = message.match(/^Array must contain at least (\d+) element\(s\)$/);
  if (arrayMin) return arrayMin[1] === '1' ? 'informe pelo menos 1 item' : `informe pelo menos ${arrayMin[1]} itens`;
  if (message.startsWith('Invalid enum value')) return 'escolha uma das opções válidas';
  return plainPortuguese(message) ? message : 'o valor não foi aceito';
}

function typeLabel(value: string): string {
  const labels: Record<string, string> = {
    string: 'texto',
    number: 'número',
    boolean: 'sim ou não',
    array: 'lista',
    object: 'objeto',
    null: 'vazio',
    undefined: 'vazio',
    integer: 'número inteiro',
    date: 'data',
  };
  return labels[value] ?? value;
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
    name: pickString(root, ['name', 'nome', 'fullName']) ?? '',
    email: pickString(root, ['email']) ?? '',
    role: pickString(root, ['role', 'perfil']) ?? '',
    permissions: Array.isArray(root.permissions)
      ? root.permissions.filter((value): value is string => typeof value === 'string')
      : undefined,
    organization: Object.keys(organization).length
      ? {
          id: requiredString(organization, ['id'], 'organização'),
          name: pickString(organization, ['name', 'nome']) ?? '',
          slug: pickString(organization, ['slug']) ?? '',
        }
      : organizationId
        ? {
            id: organizationId,
            name: '',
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
      code: pickString(root, ['code', 'codigo']),
      description: pickString(root, ['description', 'descricao']),
      zipCode: pickString(root, ['zipCode', 'cep']),
      street: pickString(root, ['street', 'logradouro']),
      number: pickString(root, ['number', 'numero']),
      complement: pickString(root, ['complement', 'complemento']),
      district: pickString(root, ['district', 'bairro']),
      city: pickString(root, ['city', 'cidade']),
      state: pickString(root, ['state', 'uf']),
      contactName: pickString(root, ['contactName', 'contato']),
      phone: pickString(root, ['phone', 'telefone']),
      notes: pickString(root, ['notes', 'observacoes']),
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

function normalizeOrderRecord(item: unknown): OrderView {
  const order: SalesOrder & Record<string, unknown> = readContract(salesOrderSchema, item, 'venda');
  return {
    id: order.id,
    number: typeof order.number === 'string' ? order.number : order.id,
    customerId: order.customerId ?? null,
    customerName: order.customerName ?? null,
    warehouseId: order.warehouseId,
    warehouseName: order.warehouseName ?? null,
    priceListId: order.priceListId ?? null,
    priceListName: order.priceListName ?? null,
    status: order.status,
    channel: typeof order.channel === 'string' ? order.channel : undefined,
    carrierName: order.carrierName ?? null,
    customerTaxPayerType: order.customerTaxPayerType ?? null,
    customerState: order.customerState ?? null,
    issuerState: order.issuerState ?? null,
    fiscalStatus: typeof order.fiscalStatus === 'string' ? order.fiscalStatus : undefined,
    reserved: order.reserved ?? false,
    total: order.total,
    createdAt: order.createdAt,
    canceledAt: order.canceledAt ?? null,
    replicaSyncedAt:
      item && typeof item === 'object' && 'replicaSyncedAt' in item
        ? typeof (item as { replicaSyncedAt?: unknown }).replicaSyncedAt === 'string'
          ? (item as { replicaSyncedAt: string }).replicaSyncedAt
          : null
        : undefined,
    items: (order.items ?? []).map((line) => ({
      productId: line.productId,
      productName: line.productName ?? '',
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      lineTotal: line.lineTotal,
    })),
  };
}

function normalizeCustomerRecord(item: unknown): CustomerView {
  const customer: Customer = readContract(customerSchema, item, 'cliente');
  return {
    id: customer.id,
    code: customer.code ?? '',
    kind: customer.kind === 'COMPANY' ? 'COMPANY' : 'PERSON',
    name: customer.name,
    tradeName: customer.tradeName ?? null,
    document: customer.document ?? null,
    stateRegistration: customer.stateRegistration ?? null,
    municipalRegistration: customer.municipalRegistration ?? null,
    taxPayerType: customer.taxPayerType ?? null,
    contactName: customer.contactName ?? null,
    email: customer.email ?? null,
    phone: customer.phone ?? null,
    mobile: customer.mobile ?? null,
    birthDate: customer.birthDate ?? null,
    zipCode: customer.zipCode ?? null,
    street: customer.street ?? null,
    number: customer.number ?? null,
    complement: customer.complement ?? null,
    district: customer.district ?? null,
    city: customer.city ?? null,
    cityCode: customer.cityCode ?? null,
    state: customer.state ?? null,
    country: customer.country ?? null,
    creditLimit: customer.creditLimit ?? null,
    paymentTermsDays: customer.paymentTermsDays ?? null,
    priceListId: customer.priceListId ?? null,
    priceListName: customer.priceListName ?? null,
    notes: customer.notes ?? null,
    status: customer.status ?? 'ACTIVE',
    createdAt: customer.createdAt,
    updatedAt: customer.updatedAt ?? null,
  };
}

function normalizeProductRecord(item: unknown): ProductView {
  const product: Product & Record<string, unknown> = readContract(productSchema, item, 'produto');
  return {
    id: product.id,
    kind: product.kind === 'SERVICE' ? 'SERVICE' : 'PRODUCT',
    name: product.name,
    sku: product.sku,
    code: product.code,
    barcode: product.barcode ?? null,
    description: product.description ?? null,
    category: product.category ?? null,
    brand: product.brand ?? null,
    unit: product.unit ?? 'UN',
    costPrice: product.costPrice ?? null,
    price: product.price,
    minimumPrice: product.minimumPrice ?? null,
    wholesalePrice: product.wholesalePrice ?? null,
    maxDiscountPercent: product.maxDiscountPercent ?? null,
    markupPercent: contractNumber(product.markupPercent),
    wholesaleMarkupPercent: contractNumber(product.wholesaleMarkupPercent),
    trackStock: product.trackStock ?? product.kind !== 'SERVICE',
    minimumStockMode: product.minimumStockMode ?? 'AUTOMATIC',
    coverageDays: product.coverageDays ?? null,
    minimumStock: product.minimumStock ?? null,
    maximumStock: product.maximumStock ?? null,
    storageType: product.storageType ?? null,
    preferredLocationId: product.preferredLocationId ?? null,
    suggestedMinimumStock: product.suggestedMinimumStock ?? null,
    effectiveMinimumStock: product.effectiveMinimumStock ?? null,
    averageDailySales: product.averageDailySales ?? null,
    salesLookbackDays: product.salesLookbackDays ?? null,
    minimumStockSource: product.minimumStockSource ?? null,
    ncm: product.ncm ?? null,
    cest: product.cest ?? null,
    originCode: product.originCode ?? null,
    taxRate: product.taxRate ?? null,
    cfopInternal: product.cfopInternal ?? null,
    cfopInterstate: product.cfopInterstate ?? null,
    icmsCst: product.icmsCst ?? null,
    icmsCsosn: product.icmsCsosn ?? null,
    pisCst: product.pisCst ?? null,
    cofinsCst: product.cofinsCst ?? null,
    icmsRate: product.icmsRate ?? null,
    icmsDestinationRate: product.icmsDestinationRate ?? null,
    pisRate: product.pisRate ?? null,
    cofinsRate: product.cofinsRate ?? null,
    ibsCbsCst: product.ibsCbsCst ?? null,
    cClassTrib: product.cClassTrib ?? null,
    grossWeight: product.grossWeight ?? null,
    netWeight: product.netWeight ?? null,
    dimensionsLength: product.dimensionsLength ?? null,
    dimensionsWidth: product.dimensionsWidth ?? null,
    dimensionsHeight: product.dimensionsHeight ?? null,
    notes: product.notes ?? null,
    status: product.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
    active: product.active,
    createdAt: product.createdAt,
    updatedAt: product.updatedAt,
  };
}

function normalizeSupplierRecord(item: unknown): SupplierView {
  const supplier: Supplier = readContract(supplierSchema, item, 'fornecedor');
  return {
    id: supplier.id,
    code: supplier.code,
    kind: supplier.kind,
    name: supplier.name,
    tradeName: supplier.tradeName,
    document: supplier.document,
    stateRegistration: supplier.stateRegistration,
    municipalRegistration: supplier.municipalRegistration,
    taxPayerType: supplier.taxPayerType,
    contactName: supplier.contactName,
    email: supplier.email,
    phone: supplier.phone,
    mobile: supplier.mobile,
    zipCode: supplier.zipCode,
    street: supplier.street,
    number: supplier.number,
    complement: supplier.complement,
    district: supplier.district,
    city: supplier.city,
    state: supplier.state,
    country: supplier.country,
    notes: supplier.notes,
    status: supplier.status,
    createdAt: supplier.createdAt,
    updatedAt: supplier.updatedAt,
  };
}

function normalizePurchaseOrderRecord(item: unknown): PurchaseOrderView {
  const order: PurchaseOrder = readContract(purchaseOrderSchema, item, 'pedido de compra');
  return {
    id: order.id,
    number: order.number,
    supplierId: order.supplierId,
    supplierName: order.supplierName,
    warehouseId: order.warehouseId,
    warehouseName: order.warehouseName,
    status: order.status,
    total: order.total,
    notes: order.notes,
    nfeAccessKey: order.nfeAccessKey ?? null,
    nfeNumber: order.nfeNumber ?? null,
    nfeSeries: order.nfeSeries ?? null,
    nfeIssuedAt: order.nfeIssuedAt ?? null,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    approvedAt: order.approvedAt,
    receivedAt: order.receivedAt,
    canceledAt: order.canceledAt,
    idempotent: order.idempotent ?? null,
    items: order.items.map((line) => ({
      id: line.id,
      productId: line.productId,
      productName: line.productName,
      productSku: line.sku,
      barcode: line.barcode ?? null,
      quantity: line.quantity,
      unitCost: line.unitCost,
      lineTotal: line.lineTotal,
      lotCode: line.lotCode ?? null,
      expiresOn: line.expiresOn ?? null,
    })),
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
