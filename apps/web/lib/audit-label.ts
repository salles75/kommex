import { formatCurrency, formatNumber } from '@/lib/format';

const ACTIONS: Record<string, string> = {
  'cash_session.opened': 'Turno de caixa aberto',
  'cash_session.closed': 'Turno de caixa fechado',
  'cash_movement.created': 'Movimento no caixa',
  'sales_order.created': 'Venda criada',
  'sales_order.updated': 'Venda alterada',
  'sales_order.confirmed': 'Venda confirmada',
  'sales_order.canceled': 'Venda cancelada',
  'sales_order.discount_authorized': 'Desconto autorizado na venda',
  'inventory.moved': 'Estoque movimentado',
  'inventory_count.posted': 'Contagem de estoque lançada',
  'inventory_transfer.created': 'Transferência criada',
  'inventory_transfer.completed': 'Transferência concluída',
  'inventory_transfer.canceled': 'Transferência cancelada',
  'warehouse.created': 'Depósito criado',
  'warehouse.updated': 'Depósito alterado',
  'warehouse_location.created': 'Endereço de estoque criado',
  'warehouse_location.updated': 'Endereço de estoque alterado',
  'purchase_order.created': 'Compra criada',
  'purchase_order.updated': 'Compra alterada',
  'purchase_order.approved': 'Compra aprovada',
  'purchase_order.received': 'Compra recebida',
  'purchase_order.canceled': 'Compra cancelada',
  'product.created': 'Produto criado',
  'product.updated': 'Produto alterado',
  'product.deleted': 'Produto excluído',
  'product.repriced': 'Preço de produtos alterado',
  'product.imported': 'Produtos importados',
  'customer.created': 'Cliente criado',
  'customer.updated': 'Cliente alterado',
  'supplier.created': 'Fornecedor criado',
  'supplier.updated': 'Fornecedor alterado',
  'price_list.created': 'Lista de preço criada',
  'price_list.updated': 'Lista de preço alterada',
  'price_list.markup_applied': 'Markup aplicado na lista de preço',
  'user.created': 'Usuário criado',
  'user.updated': 'Usuário alterado',
  'user.password_reset': 'Senha de usuário alterada',
  'organization_role.created': 'Função criada',
  'organization_role.updated': 'Função alterada',
  'organization_role.deleted': 'Função excluída',
  'organization.updated': 'Dados da empresa alterados',
  'fiscal_document.authorized': 'Nota autorizada em homologação',
  'picking_task.created': 'Separação criada',
  'picking_task.started': 'Separação iniciada',
  'picking_task.completed': 'Separação concluída',
  'picking_task.checked': 'Separação conferida',
  'picking_task.canceled': 'Separação cancelada',
  'shipment.created': 'Expedição criada',
  'sales_return.created': 'Devolução de venda criada',
  'sales_return.confirmed': 'Devolução de venda confirmada',
  'sales_return.canceled': 'Devolução de venda cancelada',
  'purchase_return.created': 'Devolução de compra criada',
  'purchase_return.confirmed': 'Devolução de compra confirmada',
  'purchase_return.canceled': 'Devolução de compra cancelada',
  'marketplace.app_saved': 'Aplicativo do canal salvo',
  'marketplace.connected': 'Canal conectado',
  'marketplace.disconnected': 'Canal desconectado',
  'marketplace.published': 'Anúncio publicado',
  'marketplace.updated': 'Anúncio alterado',
  'receivable.settled': 'Conta a receber baixada',
  'payable.settled': 'Conta a pagar baixada',
};

const ENTITIES: Record<string, string> = {
  sales_order: 'Venda',
  purchase_order: 'Compra',
  inventory_movement: 'Estoque',
  cash_session: 'Caixa',
  price_list: 'Lista de preço',
  product: 'Produto',
  customer: 'Cliente',
  supplier: 'Fornecedor',
  warehouse: 'Depósito',
  warehouse_location: 'Endereço',
  fiscal_document: 'Nota',
  user: 'Usuário',
  organization_role: 'Função',
  organization: 'Empresa',
  sales_return: 'Devolução de venda',
  purchase_return: 'Devolução de compra',
  picking_task: 'Separação',
  shipment: 'Expedição',
  receivable: 'Conta a receber',
  payable: 'Conta a pagar',
  marketplace: 'Canal',
};

const VERBS: Record<string, string> = {
  created: 'criado',
  updated: 'alterado',
  deleted: 'excluído',
  canceled: 'cancelado',
  confirmed: 'confirmado',
  opened: 'aberto',
  closed: 'fechado',
  moved: 'movimentado',
  approved: 'aprovado',
  received: 'recebido',
  authorized: 'autorizado',
  completed: 'concluído',
  started: 'iniciado',
  checked: 'conferido',
  posted: 'lançado',
  settled: 'baixado',
  imported: 'importado',
  published: 'publicado',
  connected: 'conectado',
  disconnected: 'desconectado',
  repriced: 'com preço alterado',
};

const MOVEMENTS: Record<string, string> = {
  RECEIPT: 'Entrada',
  ADJUSTMENT: 'Ajuste',
  SALE: 'Saída da venda',
  TRANSFER: 'Transferência',
  RETURN_SALE: 'Devolução de venda',
  RETURN_PURCHASE: 'Devolução de compra',
};

export function describeAuditEvent(event: {
  action: string;
  entityType?: string;
  payload?: Record<string, unknown>;
}): { title: string; detail: string | null } {
  const payload = event.payload ?? {};
  if (event.action === 'cash_movement.created') {
    const kind = payload.kind === 'WITHDRAWAL' ? 'Sangria no caixa' : 'Suprimento no caixa';
    return { title: kind, detail: moneyDetail(payload.amount) };
  }
  if (event.action === 'inventory.moved') {
    const type = typeof payload.type === 'string' ? MOVEMENTS[payload.type] : null;
    return {
      title: type ? `${type} no estoque` : 'Estoque movimentado',
      detail: quantityDetail(payload.quantity),
    };
  }
  const title = ACTIONS[event.action] ?? fallbackTitle(event.action, event.entityType);
  return { title, detail: extraDetail(event.action, payload) };
}

function fallbackTitle(action: string, entityType?: string): string {
  const [entity, verb] = action.split('.');
  const subject = ENTITIES[entity ?? ''] ?? ENTITIES[entityType ?? ''] ?? 'Registro';
  const done = VERBS[verb ?? ''] ?? 'registrado';
  return `${subject} ${done}`;
}

function extraDetail(action: string, payload: Record<string, unknown>): string | null {
  if (action === 'cash_session.closed') {
    const counted = moneyDetail(payload.countedCash);
    return counted ? `Dinheiro contado ${counted}` : null;
  }
  if (typeof payload.name === 'string' && payload.name.trim()) return payload.name.trim();
  if (Array.isArray(payload.changedFields) && payload.changedFields.length) {
    const count = payload.changedFields.length;
    return count === 1 ? '1 campo alterado' : `${count} campos alterados`;
  }
  if (action === 'receivable.settled' || action === 'payable.settled') return moneyDetail(payload.amount);
  if (typeof payload.created === 'number') return `${formatNumber(payload.created)} incluídos`;
  return null;
}

function moneyDetail(value: unknown): string | null {
  const amount = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  return Number.isFinite(amount) ? formatCurrency(amount) : null;
}

function quantityDetail(value: unknown): string | null {
  const quantity = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  return Number.isFinite(quantity) ? `Quantidade ${formatNumber(quantity)}` : null;
}
