import Decimal from 'decimal.js';
import PDFDocument from 'pdfkit';
import { create } from 'qrcode';

type Pdf = InstanceType<typeof PDFDocument>;

export type NfceParty = {
  name: string;
  document: string | null;
  stateRegistration: string | null;
  street: string | null;
  number: string | null;
  district: string | null;
  city: string | null;
  state: string | null;
  zipCode: string | null;
  phone: string | null;
};

export type NfceItem = {
  code: string;
  name: string;
  ean: string | null;
  unit: string;
  quantity: string;
  unitPrice: string;
  lineTotal: string;
};

export type NfcePayment = {
  label: string;
  amount: string;
};

export type NfceReceipt = {
  issuer: NfceParty;
  consumer: { name: string; document: string | null } | null;
  number: number | null;
  series: string;
  emittedAt: Date;
  accessKey: string | null;
  protocol: string | null;
  authorized: boolean;
  contingency?: boolean;
  testDocument: boolean;
  consultUrl: string | null;
  qrPayload: string | null;
  items: NfceItem[];
  itemQuantity: string;
  productTotal: string;
  discount: string;
  otherExpenses: string;
  total: string;
  payments: NfcePayment[];
  change: string;
  taxTotal: string | null;
};

const WIDTH = 226.77;
const MARGIN = 10;
const CONTENT = WIDTH - MARGIN * 2;

export function renderNfceDanfe(model: NfceReceipt): Promise<Buffer> {
  const itemsHeight = model.items.reduce((sum, item) => sum + estimateItemHeight(item), 28);
  const height = 760 + itemsHeight + model.payments.length * 14 + (model.qrPayload ? 170 : 24);
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: [WIDTH, height], margin: 0, compress: false });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    draw(doc, model);
    doc.end();
  });
}

function draw(doc: Pdf, model: NfceReceipt): void {
  let y = 12;
  y = block(doc, model.issuer.name.toUpperCase(), y, { size: 9, bold: true });
  const identity = issuerIdentity(model.issuer);
  if (identity) y = block(doc, identity, y, { size: 6.5 });
  const address = issuerAddress(model.issuer);
  if (address) y = block(doc, address, y, { size: 6.5 });
  y = rule(doc, y + 2);
  y = block(doc, 'DANFE NFC-e', y, { size: 8, bold: true });
  y = block(doc, 'Documento Auxiliar da Nota Fiscal Eletrônica para Consumidor Final', y, { size: 6.5 });
  y = block(doc, 'Não permite aproveitamento de crédito de ICMS', y, { size: 6 });
  y = rule(doc, y + 1);
  y = block(doc, 'DETALHE DA VENDA', y, { size: 7, bold: true });
  y = items(doc, model, y + 2);
  y = rule(doc, y);
  y = pair(doc, 'QTD. TOTAL DE ITENS', quantity(model.itemQuantity), y);
  y = pair(doc, 'VALOR DOS PRODUTOS', money(model.productTotal), y);
  y = pair(doc, 'DESCONTO', blankMoney(model.discount), y);
  y = pair(doc, 'OUTRAS DESPESAS', blankMoney(model.otherExpenses), y);
  y = pair(doc, 'VALOR TOTAL R$', money(model.total), y, true);
  y = rule(doc, y);
  y = pair(doc, 'FORMAS DE PAGAMENTO', 'Valor pago', y, true);
  for (const payment of model.payments) y = pair(doc, payment.label, money(payment.amount), y);
  if (new Decimal(model.change || 0).gt(0)) y = pair(doc, 'TROCO', money(model.change), y);
  y = rule(doc, y);
  y = block(doc, 'CONSULTA PELA CHAVE DE ACESSO', y, { size: 6.5, bold: true });
  if (model.consultUrl) y = block(doc, model.consultUrl, y, { size: 5.5 });
  y = block(doc, 'CHAVE DE ACESSO', y, { size: 6.5, bold: true });
  y = block(
    doc,
    model.accessKey && /^\d{44}$/.test(model.accessKey) ? groupKey(model.accessKey) : 'Chave de acesso ainda não gerada.',
    y,
    { size: 6.5 },
  );
  y = rule(doc, y);
  y = block(doc, 'CONSUMIDOR', y, { size: 7, bold: true });
  y = block(doc, consumerLine(model), y, { size: 7 });
  y = rule(doc, y);
  y = block(doc, `Nº ${padNumber(model.number)}  Série ${model.series}`, y, { size: 8, bold: true });
  y = block(doc, `${formatDate(model.emittedAt)} ${formatTime(model.emittedAt)}  -  Via Consumidor`, y, { size: 6.5 });
  y = block(doc, 'PROTOCOLO DE AUTORIZAÇÃO', y + 2, { size: 6.5, bold: true });
  y = block(doc, protocolLine(model), y, { size: 6.5 });
  if (model.contingency && !model.authorized) {
    y = block(doc, 'EMITIDA EM CONTINGÊNCIA OFFLINE', y + 4, { size: 6.5, bold: true });
    y = block(doc, 'PENDENTE DE TRANSMISSÃO À SEFAZ', y, { size: 6.5, bold: true });
  }
  if (model.qrPayload) {
    y = block(doc, 'Consulta via leitor de QR Code', y + 2, { size: 6 });
    y = drawQr(doc, model.qrPayload, y + 2);
  }
  y = rule(doc, y + 2);
  y = block(doc, 'ÁREA DE MENSAGEM DE INTERESSE DO CONTRIBUINTE', y, { size: 5.5, bold: true });
  y = pair(doc, 'Tributos totais (Lei 12.741)', model.taxTotal == null ? 'Não calculado' : money(model.taxTotal), y);
  if (model.testDocument) {
    y = block(doc, 'NFC-e EMITIDA EM AMBIENTE DE HOMOLOGAÇÃO', y + 4, { size: 6, bold: true });
    y = block(doc, 'SEM VALOR FISCAL', y, { size: 6.5, bold: true });
  }
  void y;
}

function items(doc: Pdf, model: NfceReceipt, y: number): number {
  const columns = [40, 74, 22, 16, 28, 26];
  const headers = ['CÓDIGO', 'DESCRIÇÃO', 'QTD', 'UN', 'VL UN', 'VL TOT'];
  let x = MARGIN;
  doc.font('Helvetica-Bold').fontSize(5.5).fillColor('#111');
  headers.forEach((header, index) => {
    const width = columns[index] ?? 20;
    doc.text(header, x, y, { width: width - 1, lineBreak: false });
    x += width;
  });
  y += 9;
  const source = model.items.length ? model.items : [];
  for (const item of source) {
    const nameWidth = (columns[1] ?? 74) - 1;
    doc.font('Helvetica').fontSize(6);
    const nameHeight = Math.max(8, doc.heightOfString(item.name, { width: nameWidth }));
    const rowHeight = nameHeight + 1;
    const cells = [
      item.code,
      item.name,
      quantity(item.quantity),
      item.unit,
      money(item.unitPrice),
      money(item.lineTotal),
    ];
    x = MARGIN;
    doc.fillColor('#111');
    cells.forEach((cell, index) => {
      const width = columns[index] ?? 20;
      const align = index >= 4 ? 'right' : 'left';
      doc.text(cell, x, y, { width: width - 1, height: rowHeight, align });
      x += width;
    });
    y += rowHeight;
    if (item.ean) {
      doc.font('Helvetica').fontSize(5.5).text(`EAN ${item.ean}`, MARGIN, y, { width: CONTENT });
      y += doc.heightOfString(`EAN ${item.ean}`, { width: CONTENT }) + 1;
    }
  }
  return y + 2;
}

function estimateItemHeight(item: NfceItem): number {
  const nameLines = Math.max(1, Math.ceil(item.name.length / 18));
  return 10 + nameLines * 8 + (item.ean ? 10 : 0);
}

function drawQr(doc: Pdf, payload: string, y: number): number {
  const modules = create(payload, { errorCorrectionLevel: 'M' }).modules;
  const size = 118;
  const cell = size / modules.size;
  const x = (WIDTH - size) / 2;
  doc.fillColor('#111');
  for (let row = 0; row < modules.size; row += 1) {
    for (let col = 0; col < modules.size; col += 1) {
      if (modules.get(row, col)) doc.rect(x + col * cell, y + row * cell, cell + 0.2, cell + 0.2).fill();
    }
  }
  return y + size + 6;
}

function issuerIdentity(issuer: NfceParty): string {
  const parts = [];
  const document = formatDocument(issuer.document);
  if (document) parts.push(`CNPJ ${document}`);
  if (issuer.stateRegistration) parts.push(`I.E. ${issuer.stateRegistration}`);
  return parts.join('  ');
}

function issuerAddress(issuer: NfceParty): string {
  const street = [issuer.street, issuer.number].filter(Boolean).join(', ');
  const place = [issuer.district, issuer.city, issuer.state].filter(Boolean).join(' - ');
  const phone = issuer.phone ? `Fone ${issuer.phone}` : '';
  return [street, place, formatZip(issuer.zipCode), phone].filter(Boolean).join(' - ');
}

function consumerLine(model: NfceReceipt): string {
  if (!model.consumer) return 'NOME: NÃO IDENTIFICADO';
  const document = formatDocument(model.consumer.document);
  return document ? `${model.consumer.name}  ${document}` : model.consumer.name;
}

function protocolLine(model: NfceReceipt): string {
  const sandbox = !model.authorized || !model.protocol || model.protocol.startsWith('SANDBOX');
  if (sandbox) return 'DOCUMENTO SEM VALOR FISCAL';
  return `${model.protocol}  ${formatDate(model.emittedAt)} ${formatTime(model.emittedAt)}`;
}

function block(
  doc: Pdf,
  text: string,
  y: number,
  options: { size?: number; bold?: boolean },
): number {
  const size = options.size ?? 7;
  doc.font(options.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size).fillColor('#111');
  const height = doc.heightOfString(text, { width: CONTENT, align: 'center' });
  doc.text(text, MARGIN, y, { width: CONTENT, align: 'center' });
  return y + height + 2;
}

function pair(doc: Pdf, left: string, right: string, y: number, bold = false): number {
  doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(6.5).fillColor('#111');
  const leftWidth = CONTENT * 0.62;
  const height = Math.max(8, doc.heightOfString(left, { width: leftWidth }));
  doc.text(left, MARGIN, y, { width: leftWidth });
  doc.text(right, MARGIN + leftWidth, y, { width: CONTENT - leftWidth, align: 'right' });
  return y + height + 2;
}

function rule(doc: Pdf, y: number): number {
  doc.save();
  doc.moveTo(MARGIN, y).lineTo(WIDTH - MARGIN, y).dash(1, { space: 1 }).strokeColor('#111').lineWidth(0.5).stroke();
  doc.restore();
  return y + 6;
}

function padNumber(number: number | null): string {
  return String(number ?? 0).padStart(6, '0');
}

function groupKey(key: string): string {
  return key.replace(/(\d{4})(?=\d)/g, '$1 ').trim();
}

function formatDocument(value: string | null): string {
  const digits = (value ?? '').replace(/\D/g, '');
  if (digits.length === 14) return digits.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5');
  if (digits.length === 11) return digits.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
  return '';
}

function formatZip(value: string | null): string {
  const digits = (value ?? '').replace(/\D/g, '');
  if (digits.length !== 8) return '';
  return digits.replace(/(\d{5})(\d{3})/, '$1-$2');
}

function money(amount: string | null): string {
  const fixed = new Decimal(amount && amount.trim() ? amount : 0).toFixed(2);
  const negative = fixed.startsWith('-');
  const [ints, frac] = fixed.replace('-', '').split('.');
  return `${negative ? '-' : ''}${(ints ?? '0').replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${frac ?? '00'}`;
}

function blankMoney(amount: string): string {
  return new Decimal(amount || 0).isZero() ? '—' : money(amount);
}

function quantity(amount: string): string {
  const fixed = new Decimal(amount || 0).toFixed(3).replace(/\.?0+$/, '');
  return fixed.replace('.', ',');
}

function formatDate(date: Date): string {
  const local = shift(date);
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${pad(local.getUTCDate())}/${pad(local.getUTCMonth() + 1)}/${local.getUTCFullYear()}`;
}

function formatTime(date: Date): string {
  const local = shift(date);
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${pad(local.getUTCHours())}:${pad(local.getUTCMinutes())}`;
}

function shift(date: Date): Date {
  return new Date(date.getTime() - 3 * 3_600_000);
}
