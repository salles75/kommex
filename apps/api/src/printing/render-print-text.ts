import type { PrintDocument } from '@kommex/contracts';

const METHODS: Record<string, string> = {
  CASH: 'Dinheiro',
  PIX: 'PIX',
  CARD: 'Cartao de credito',
  DEBIT: 'Cartao de debito',
  STORE_CREDIT: 'Credito da loja',
};

function widthFor(paper: string): number {
  if (paper === 'THERMAL_58') return 32;
  if (paper === 'A4') return 72;
  return 42;
}

function line(width: number, left: string, right = ''): string {
  if (!right) return left.slice(0, width);
  const room = Math.max(width - right.length - 1, 1);
  return `${left.slice(0, room)} ${right}`.slice(0, width);
}

function money(value: number): string {
  return value.toFixed(2).replace('.', ',');
}

export function renderPrintText(document: PrintDocument): string {
  const width = widthFor(document.paper);
  const copies = Math.min(Math.max(document.copies || 1, 1), 5);
  const rule = '-'.repeat(width);
  const body = [
    document.issuerName,
    document.issuerDocument ? `CNPJ ${document.issuerDocument}` : '',
    document.issuerAddress ?? '',
    rule,
    document.title,
    [document.number ? `No ${document.number}` : '', document.issuedAt.slice(0, 16).replace('T', ' ')]
      .filter(Boolean)
      .join(' '),
    document.customerName ? `Cliente: ${document.customerName}` : 'Consumidor',
    document.customerDocument ?? '',
    rule,
    ...document.items.flatMap((item) => [
      item.name,
      line(width, `${item.quantity} x ${money(item.unitPrice)}`, money(item.lineTotal)),
    ]),
    rule,
    document.discountTotal > 0 ? line(width, 'Desconto', money(document.discountTotal)) : '',
    line(width, 'Total', money(document.total)),
    ...document.payments.map((payment) =>
      line(width, METHODS[payment.method] ?? payment.method, money(payment.amount)),
    ),
    document.changeAmount > 0 ? line(width, 'Troco', money(document.changeAmount)) : '',
    document.fiscalNumber ? `Fiscal ${document.fiscalNumber} ${document.fiscalStatus ?? ''}`.trim() : '',
    document.fiscalProtocol ? `Protocolo ${document.fiscalProtocol}` : '',
    document.note,
  ]
    .filter((row) => row !== '')
    .join('\n');

  return Array.from({ length: copies }, (_, index) =>
    copies > 1 ? `${body}\nVia ${index + 1}/${copies}` : body,
  ).join('\n\f\n');
}
