const currencyFormatter = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
});

const numberFormatter = new Intl.NumberFormat('pt-BR');

const calendarFormatter = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

const dateFormatter = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

export function formatCurrency(value: number | null): string {
  return value === null ? 'Não informado' : currencyFormatter.format(value);
}

export function formatNumber(value: number | null): string {
  return value === null ? 'Não informado' : numberFormatter.format(value);
}

const CALENDAR_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const CALENDAR_PREFIX = /^(\d{4})-(\d{2})-(\d{2})(?:$|T)/;

export function formatCalendarDate(value: string | null | undefined): string {
  if (!value) return '';
  const match = CALENDAR_PREFIX.exec(value.trim());
  if (!match) return value;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

export function maskCalendarDate(value: string): string {
  const digits = value.replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}

export function parseCalendarDate(value: string): string | null {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value.trim());
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return `${match[3]}-${match[2]}-${match[1]}`;
}

export function readCalendarDate(
  form: FormData,
  name: string,
): { value: string | null; error: string | null } {
  const text = String(form.get(`${name}Text`) ?? '').trim();
  const iso = String(form.get(name) ?? '').trim();
  if (!text) return { value: null, error: null };
  if (!parseCalendarDate(text) || !iso) return { value: null, error: 'Use o formato DD/MM/AAAA.' };
  return { value: iso, error: null };
}

export function formatLocalDate(value: string | Date): string {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? 'Data inválida' : calendarFormatter.format(date);
}

export function formatDate(value: string | null): string {
  if (!value) return 'Não informada';
  if (CALENDAR_DATE.test(value.trim())) return formatCalendarDate(value);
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
