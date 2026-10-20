const currencyFormatter = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
});

const numberFormatter = new Intl.NumberFormat('pt-BR');

const dateFormatter = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short',
  timeStyle: 'short',
});

export function formatCurrency(value: number | null): string {
  return value === null ? 'Não informado' : currencyFormatter.format(value);
}

export function formatNumber(value: number | null): string {
  return value === null ? 'Não informado' : numberFormatter.format(value);
}

export function formatDate(value: string | null): string {
  if (!value) return 'Não informada';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Data inválida' : dateFormatter.format(date);
}

export function initials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('');
}

export function humanizeStatus(status: string): string {
  const normalized = status.toUpperCase();
  const labels: Record<string, string> = {
    DRAFT: 'Rascunho',
    APPROVED: 'Aprovada',
    RECEIVED: 'Recebida',
    PENDING: 'Pendente',
    CONFIRMED: 'Confirmada',
    PROCESSING: 'Em processamento',
    COMPLETED: 'Concluída',
    CANCELED: 'Cancelada',
    CANCELLED: 'Cancelada',
    ACTIVE: 'Ativo',
    INACTIVE: 'Inativo',
    BLOCKED: 'Bloqueado',
    RETAIL: 'Varejo',
    WHOLESALE: 'Atacado',
    PROMOTIONAL: 'Promocional',
    AUTOMATIC: 'Automático',
    MANUAL: 'Manual',
    GENERAL: 'Geral',
    PICKING: 'Picking',
    RESERVED: 'Reservado',
    SHIPPED: 'Enviado',
    BULK: 'Armazenagem',
    RECEIVING: 'Recebimento',
    QUARANTINE: 'Quarentena',
    RETURNS: 'Devoluções',
    COLD: 'Refrigerado',
    HIGH_VALUE: 'Alto valor',
    SHARED: 'Compartilhada',
    EXCLUSIVE: 'Exclusiva',
    OPEN: 'Aberto',
    CLOSED: 'Fechado',
    AUTHORIZED: 'Autorizado',
    QUEUED: 'Na fila',
    REJECTED: 'Rejeitado',
    NFCE: 'NFC-e',
    NFE: 'NF-e',
  };
  return labels[normalized] ?? status;
}

export function formatLocationOccupancy(location: {
  occupancyMode?: string | null;
  empty?: boolean;
  occupiedQuantity?: number | null;
  capacityQuantity?: number | null;
  occupantCount?: number;
  occupants?: Array<{ productName?: string | null; sku?: string | null }>;
}): string {
  if (location.empty !== false && (location.occupiedQuantity ?? 0) <= 0) {
    return location.occupancyMode === 'EXCLUSIVE' ? 'Vazia (exclusiva)' : 'Vazia';
  }
  const occupant = location.occupants?.[0];
  const occupantLabel = occupant?.productName || occupant?.sku;
  if (location.occupancyMode === 'EXCLUSIVE') {
    return occupantLabel ? `Exclusiva · ${occupantLabel}` : 'Exclusiva';
  }
  const occupied = formatNumber(location.occupiedQuantity ?? 0);
  const count = location.occupantCount ?? location.occupants?.length ?? 0;
  const productsLabel = `${count} ${count === 1 ? 'produto' : 'produtos'}`;
  if (location.capacityQuantity != null) {
    return `${occupied}/${formatNumber(location.capacityQuantity)} · ${productsLabel}`;
  }
  return `${productsLabel} · ${occupied}`;
}
