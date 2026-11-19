export interface ReportIdentity {
  company: string;
  document: string | null;
  place: string | null;
  title: string;
  period: string;
  issuedAt: string;
  notes: string[];
}

export interface ReportKpi {
  label: string;
  value: string;
}

export type ReportValueKind = 'text' | 'money' | 'quantity' | 'percent' | 'integer';

export interface ReportColumn {
  header: string;
  width: number;
  align?: 'left' | 'right';
  kind?: ReportValueKind;
  total?: boolean;
}

export interface ReportTable {
  name: string;
  columns: ReportColumn[];
  rows: Array<Array<string | number | null>>;
  empty: string;
}

export interface ReportDocument {
  identity: ReportIdentity;
  kpis: ReportKpi[];
  tables: ReportTable[];
  fileBase: string;
  orientation: 'portrait' | 'landscape';
}

export interface ReportFile {
  fileName: string;
  contentType: string;
  contentBase64: string;
}

export function brazilianDate(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!match) return iso;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

export function brazilianDateTime(value = new Date()): string {
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(value);
}

export function fileDate(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!match) return iso;
  return `${match[3]}-${match[2]}-${match[1]}`;
}

export function formatDocument(value: string | null): string | null {
  if (!value) return null;
  const digits = value.replace(/\D/g, '');
  if (digits.length === 14) {
    return digits.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  }
  if (digits.length === 11) {
    return digits.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
  }
  return value;
}

export function moneyText(value: number | null): string {
  if (value == null) return '—';
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);
}

export function quantityText(value: number | null): string {
  if (value == null) return '—';
  return new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 4 }).format(value);
}

export function integerText(value: number | null): string {
  if (value == null) return '—';
  return new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 }).format(value);
}

export function percentText(value: number | null): string {
  if (value == null) return '—';
  return `${new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value)}%`;
}

export function displayValue(value: string | number | null, kind: ReportValueKind = 'text'): string {
  if (value == null || value === '') return '—';
  if (typeof value === 'string') return value;
  if (kind === 'money') return moneyText(value);
  if (kind === 'quantity') return quantityText(value);
  if (kind === 'integer') return integerText(value);
  if (kind === 'percent') return percentText(value);
  return String(value);
}

export function columnTotal(column: ReportColumn, rows: ReportTable['rows'], index: number): number | null {
  if (!column.total) return null;
  return rows.reduce((sum, row) => sum + (typeof row[index] === 'number' ? row[index] : 0), 0);
}

export const MOVEMENT_LABEL: Record<string, string> = {
  RECEIPT: 'Compra',
  SALE: 'Venda',
  TRANSFER: 'Transferência',
  ADJUSTMENT: 'Ajuste',
  RETURN_SALE: 'Devolução de venda',
  RETURN_PURCHASE: 'Devolução ao fornecedor',
};
