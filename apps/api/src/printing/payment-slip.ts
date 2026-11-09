import type { PrintDocument } from '@kommex/contracts';
import PDFDocument from 'pdfkit';

type Pdf = InstanceType<typeof PDFDocument>;

const METHODS: Record<string, string> = {
  CASH: 'Dinheiro',
  DEBIT: 'Cartão débito',
  CARD: 'Cartão crédito',
  CHEQUE: 'Cheque',
  PIX: 'Pix',
  STORE_CREDIT: 'Crédito da loja',
};

export function renderPaymentSlip(document: PrintDocument): Promise<Buffer> {
  const width = document.paper === 'THERMAL_58' ? 164.41 : 226.77;
  const copies = Math.min(Math.max(document.copies || 1, 1), 5);
  const height = measure(width, (doc) => draw(doc, document, width, copies > 1 ? 'Via 1/1' : null));
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: [width, height], margin: 0, compress: false });
    keepThermalPage(doc);
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    for (let copy = 0; copy < copies; copy += 1) {
      if (copy > 0) doc.addPage({ size: [width, height], margin: 0 });
      draw(doc, document, width, copies > 1 ? `Via ${copy + 1}/${copies}` : null);
    }
    doc.end();
  });
}

function measure(width: number, drawPage: (doc: Pdf) => number): number {
  const doc = new PDFDocument({ size: [width, 2400], margin: 0, compress: false });
  doc.on('data', () => undefined);
  const bottom = drawPage(doc);
  doc.end();
  // A página mais larga do que alta vira paisagem. A bobina de 80 mm gira esse
  // PDF e estica o cupom. A altura acompanha o que foi impresso e, no mínimo,
  // passa da largura para a folha continuar em pé, como o DANFE da NFC-e.
  return Math.max(Math.ceil(bottom + 8), Math.ceil(width) + 1);
}

function keepThermalPage(doc: Pdf): void {
  const editable = doc as Pdf & {
    ref?: (data: object) => unknown;
    _root?: { data: Record<string, unknown> };
  };
  if (!editable.ref || !editable._root) return;
  editable._root.data.ViewerPreferences = editable.ref({
    PrintScaling: 'None',
    PickTrayByPDFSize: true,
  });
}

function draw(doc: Pdf, document: PrintDocument, width: number, via: string | null): number {
  // A bobina de 80 mm só imprime cerca de 72 mm. Margem de 8 pt entra na faixa
  // morta e a térmica corta a primeira letra e o último dígito.
  const margin = 16;
  const content = width - margin * 2;
  let y = 10;

  const block = (text: string, size: number, bold = false) => {
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size).fillColor('#111');
    const height = doc.heightOfString(text, { width: content, align: 'center' });
    doc.text(text, margin, y, { width: content, align: 'center' });
    y += height + 2;
  };
  const pair = (left: string, right: string, bold = false) => {
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(7).fillColor('#111');
    const leftWidth = content * 0.58;
    const height = Math.max(9, doc.heightOfString(left, { width: leftWidth }));
    doc.text(left, margin, y, { width: leftWidth });
    doc.text(right, margin + leftWidth, y, { width: content - leftWidth, align: 'right' });
    y += height + 1;
  };
  const rule = () => {
    y += 3;
    doc.save();
    doc.moveTo(margin, y).lineTo(width - margin, y).dash(1, { space: 1 }).strokeColor('#111').lineWidth(0.4).stroke();
    doc.restore();
    y += 6;
  };

  block(document.issuerName, 9, true);
  if (document.issuerDocument?.trim()) block(`CNPJ ${document.issuerDocument.trim()}`, 6.5);
  if (document.issuerAddress?.trim()) block(document.issuerAddress.trim(), 6.5);
  rule();
  block(document.title, 8, true);
  if (document.number) block(`Venda Nº ${document.number}`, 7, true);
  block(formatWhen(document.issuedAt), 6.5);
  if (via) block(via, 6.5);
  if (document.customerName?.trim()) {
    const customerDocument = document.customerDocument?.trim();
    block(
      customerDocument
        ? `Cliente: ${document.customerName.trim()} · ${customerDocument}`
        : `Cliente: ${document.customerName.trim()}`,
      7,
    );
  }
  rule();
  for (const item of document.items) {
    doc.font('Helvetica').fontSize(7).fillColor('#111');
    const nameHeight = Math.max(8, doc.heightOfString(item.name, { width: content }));
    doc.text(item.name, margin, y, { width: content });
    y += nameHeight + 1;
    pair(`${formatQty(item.quantity)} x ${money(item.unitPrice)}`, money(item.lineTotal));
  }
  rule();
  const productTotal = document.total + document.discountTotal - (document.surchargeTotal ?? 0);
  if (!sameMoney(productTotal, document.total)) pair('Total compra', money(productTotal));
  if (!isZero(document.discountTotal)) pair('Desconto', money(document.discountTotal));
  if (!isZero(document.surchargeTotal ?? 0)) pair('Acréscimo', money(document.surchargeTotal ?? 0));
  pair('Total', money(document.total), true);
  const payments = document.payments.filter((payment) => !isZero(payment.amount));
  if (payments.length > 0) {
    rule();
    block('Formas de pagamento', 7, true);
    for (const payment of payments) pair(label(payment.method), money(payment.amount));
  }
  if (!isZero(document.changeAmount)) pair('Troco', money(document.changeAmount));
  if (document.operatorName?.trim()) block(`Operador: ${document.operatorName.trim()}`, 6.5);
  if (document.note.trim()) block(document.note.trim(), 7, true);
  return y + 4;
}

function label(method: string): string {
  return METHODS[method] ?? method;
}

function isZero(value: number): boolean {
  return Math.abs(value) < 0.005;
}

function sameMoney(left: number, right: number): boolean {
  return Math.abs(left - right) < 0.005;
}

function money(value: number): string {
  const fixed = value.toFixed(2);
  const negative = fixed.startsWith('-');
  const [ints, frac] = fixed.replace('-', '').split('.');
  return `${negative ? '-' : ''}${(ints ?? '0').replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${frac ?? '00'}`;
}

function formatQty(value: number): string {
  const fixed = value.toFixed(3).replace(/\.?0+$/, '');
  return fixed.replace('.', ',');
}

function formatWhen(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const local = new Date(date.getTime() - 3 * 3_600_000);
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${pad(local.getUTCDate())}/${pad(local.getUTCMonth() + 1)}/${local.getUTCFullYear()} ${pad(local.getUTCHours())}:${pad(local.getUTCMinutes())}:${pad(local.getUTCSeconds())}`;
}
