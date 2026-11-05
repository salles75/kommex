import Decimal from 'decimal.js';
import PDFDocument from 'pdfkit';

type Pdf = InstanceType<typeof PDFDocument>;

export type DanfeParty = {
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

export type DanfeItem = {
  code: string;
  name: string;
  ncm: string | null;
  cst: string | null;
  cfop: string | null;
  unit: string;
  quantity: string;
  unitPrice: string;
  lineTotal: string;
  icmsBase: string | null;
  icmsAmount: string | null;
  icmsRate: string | null;
};

export type DanfeInvoice = {
  number: string;
  dueDate: string | null;
  amount: string;
};

export type DanfeModel = {
  issuer: DanfeParty;
  recipient: DanfeParty | null;
  number: number | null;
  series: string;
  emittedAt: Date;
  operation: 'SAIDA' | 'ENTRADA';
  nature: string;
  accessKey: string | null;
  protocol: string | null;
  environment: 'PRODUCTION' | 'HOMOLOGATION';
  authorized: boolean;
  testDocument: boolean;
  orderNumber: string | null;
  carrierName: string | null;
  freightAmount: string;
  productTotal: string;
  icmsBase: string | null;
  icmsAmount: string | null;
  invoices: DanfeInvoice[];
  items: DanfeItem[];
  extra: string | null;
  draft?: boolean;
};

const PATTERNS = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122212', '122122', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
];

export function encodeCode128C(value: string): number[] {
  const digits = value.replace(/\D/g, '');
  if (digits.length === 0 || digits.length % 2 !== 0) throw new Error('Chave inválida para o código de barras');
  const codes = [105];
  for (let index = 0; index < digits.length; index += 2) codes.push(Number(digits.slice(index, index + 2)));
  const checksum = codes.reduce((total, code, index) => total + code * (index === 0 ? 1 : index), 0) % 103;
  return [...codes, checksum, 106];
}

export function renderDanfe(model: DanfeModel): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 0, compress: false });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    draw(doc, model);
    doc.end();
  });
}

const LEFT = 18;
const RIGHT = 577;
const WIDTH = RIGHT - LEFT;

function draw(doc: Pdf, model: DanfeModel): void {
  let y = 16;
  y = canhoto(doc, model, y);
  y = header(doc, model, y + 4);
  y = identity(doc, model, y);
  y = recipient(doc, model, y);
  y = invoices(doc, model, y);
  y = taxes(doc, model, y);
  y = carrier(doc, model, y);
  y = items(doc, model, y);
  y = services(doc, y);
  y = notes(doc, model, y);
  footer(doc, model, y);
  if (model.draft) watermark(doc);
}

function canhoto(doc: Pdf, model: DanfeModel, y: number): number {
  const height = 42;
  const slip = 78;
  frame(doc, LEFT, y, WIDTH - slip, height);
  doc.font('Helvetica').fontSize(6).fillColor('#111').text(
    `RECEBEMOS DE ${model.issuer.name.toUpperCase()} OS PRODUTOS CONSTANTES DA NOTA FISCAL ELETRÔNICA INDICADA AO LADO`,
    LEFT + 4,
    y + 4,
    { width: WIDTH - slip - 8, height: 16 },
  );
  doc.fontSize(6).text('Data de recebimento', LEFT + 4, y + 26, { lineBreak: false });
  doc.text('Identificação e assinatura do recebedor', LEFT + 150, y + 26, { lineBreak: false });
  frame(doc, RIGHT - slip, y, slip, height);
  doc.font('Helvetica-Bold').fontSize(8).text('NF-e', RIGHT - slip + 6, y + 4, { lineBreak: false });
  doc.fontSize(9).text(noteNumber(model), RIGHT - slip + 6, y + 16, { width: slip - 10, lineBreak: false });
  doc.font('Helvetica').fontSize(7).text(`Série ${model.series}`, RIGHT - slip + 6, y + 28, { lineBreak: false });
  return y + height;
}

function header(doc: Pdf, model: DanfeModel, y: number): number {
  const height = 102;
  const center = 118;
  const right = 210;
  frame(doc, LEFT, y, WIDTH - center - right, height);
  frame(doc, LEFT + WIDTH - center - right, y, center, height);
  frame(doc, RIGHT - right, y, right, height);
  const issuerX = LEFT + 6;
  doc.save();
  doc.circle(issuerX + 14, y + 18, 12).lineWidth(0.8).strokeColor('#111').stroke();
  doc.restore();
  doc.font('Helvetica-Bold').fontSize(7).fillColor('#111').text(initials(model.issuer.name), issuerX + 6, y + 15, {
    width: 16,
    align: 'center',
    lineBreak: false,
  });
  doc.font('Helvetica-Bold').fontSize(8).text(model.issuer.name, issuerX, y + 34, {
    width: WIDTH - center - right - 12,
    height: 22,
  });
  doc.font('Helvetica').fontSize(6.5).text(addressLines(model.issuer).join('\n'), issuerX, y + 56, {
    width: WIDTH - center - right - 12,
    height: 40,
  });

  const mid = LEFT + WIDTH - center - right;
  doc.font('Helvetica-Bold').fontSize(12).text('DANFE', mid + 6, y + 8, { width: center - 12, align: 'center' });
  doc.font('Helvetica').fontSize(6).text('Documento Auxiliar da\nNota Fiscal Eletrônica', mid + 6, y + 24, {
    width: center - 12,
    align: 'center',
  });
  doc.fontSize(6.5).text('0 - Entrada', mid + 8, y + 52, { lineBreak: false });
  doc.text('1 - Saída', mid + 8, y + 62, { lineBreak: false });
  frame(doc, mid + center - 28, y + 50, 16, 16);
  doc.font('Helvetica-Bold').fontSize(10).text(model.operation === 'ENTRADA' ? '0' : '1', mid + center - 28, y + 53, {
    width: 16,
    align: 'center',
    lineBreak: false,
  });
  doc.font('Helvetica-Bold').fontSize(8).text(noteNumber(model), mid + 6, y + 74, {
    width: center - 12,
    align: 'center',
    lineBreak: false,
  });
  doc.font('Helvetica').fontSize(7).text(`Série ${model.series}   Página 1/1`, mid + 6, y + 86, {
    width: center - 12,
    align: 'center',
    lineBreak: false,
  });

  const barX = RIGHT - right + 8;
  if (model.draft) {
    doc.font('Helvetica-Bold').fontSize(8).fillColor('#9a3412').text('SEM VALOR FISCAL', barX, y + 18, {
      width: right - 16,
      align: 'center',
    });
    doc.fontSize(7).text('PREVISÃO DE FATURAMENTO', barX, y + 36, { width: right - 16, align: 'center' });
    doc.font('Helvetica').fontSize(7).fillColor('#111').text(
      model.orderNumber ? `Pedido ${model.orderNumber}` : '',
      barX,
      y + 56,
      { width: right - 16, align: 'center', lineBreak: false },
    );
    return y + height;
  }
  if (model.accessKey && /^\d{44}$/.test(model.accessKey)) {
    drawBarcode(doc, model.accessKey, barX, y + 8, right - 16, 36);
    doc.font('Helvetica').fontSize(6).fillColor('#111').text(groupKey(model.accessKey), barX, y + 48, {
      width: right - 16,
      align: 'center',
    });
  } else {
    doc.font('Helvetica').fontSize(7).fillColor('#111').text('Chave de acesso ainda não gerada.', barX, y + 24, {
      width: right - 16,
      align: 'center',
    });
  }
  doc.fontSize(6).text('Consulta de autenticidade no portal nacional da NF-e\nwww.nfe.fazenda.gov.br/portal', barX, y + 68, {
    width: right - 16,
    align: 'center',
  });
  return y + height;
}

function identity(doc: Pdf, model: DanfeModel, y: number): number {
  const natureW = 340;
  frame(doc, LEFT, y, natureW, 24);
  frame(doc, LEFT + natureW, y, WIDTH - natureW, 24);
  caption(doc, 'Natureza da operação', LEFT + 3, y + 2);
  value(doc, model.nature, LEFT + 3, y + 11, natureW - 6);
  caption(doc, 'Protocolo de autorização de uso', LEFT + natureW + 3, y + 2);
  const protocol = model.draft
    ? 'SEM VALOR FISCAL'
    : model.testDocument
      ? 'DOCUMENTO SEM VALOR FISCAL'
      : model.protocol
        ? `${model.protocol}  ${formatDate(model.emittedAt)} ${formatTime(model.emittedAt)}`
        : 'Sem protocolo';
  doc.font('Helvetica-Bold').fontSize(7).fillColor(model.draft || model.testDocument ? '#9a3412' : '#111').text(protocol, LEFT + natureW + 3, y + 12, {
    width: WIDTH - natureW - 6,
    lineBreak: false,
  });

  y += 24;
  const ieW = 170;
  const cnpjW = 150;
  frame(doc, LEFT, y, ieW, 20);
  frame(doc, LEFT + ieW, y, cnpjW, 20);
  frame(doc, LEFT + ieW + cnpjW, y, WIDTH - ieW - cnpjW, 20);
  caption(doc, 'Inscrição estadual', LEFT + 3, y + 2);
  value(doc, model.issuer.stateRegistration ?? '', LEFT + 3, y + 10, ieW - 6);
  caption(doc, 'CNPJ', LEFT + ieW + 3, y + 2);
  value(doc, formatDocument(model.issuer.document), LEFT + ieW + 3, y + 10, cnpjW - 6);
  caption(doc, 'Chave de acesso', LEFT + ieW + cnpjW + 3, y + 2);
  value(doc, model.accessKey ? groupKey(model.accessKey) : '', LEFT + ieW + cnpjW + 3, y + 10, WIDTH - ieW - cnpjW - 6);
  return y + 20;
}

function recipient(doc: Pdf, model: DanfeModel, y: number): number {
  const height = 58;
  frame(doc, LEFT, y, WIDTH, height);
  doc.font('Helvetica-Bold').fontSize(7).fillColor('#111').text('Destinatário / Remetente', LEFT + 3, y + 2, { lineBreak: false });
  const person = model.recipient;
  const columns = [
    ['Nome / Razão social', person?.name ?? 'Não informado', 250],
    ['CNPJ / CPF', formatDocument(person?.document ?? null), 130],
    ['Inscrição estadual', person?.stateRegistration ?? '', 100],
    ['Data de emissão', formatDate(model.emittedAt), 79],
  ] as const;
  let x = LEFT;
  columns.forEach(([label, text, width], index) => {
    if (index > 0) doc.moveTo(x, y + 12).lineTo(x, y + 28).strokeColor('#111').lineWidth(0.4).stroke();
    caption(doc, label, x + 3, y + 13);
    value(doc, text, x + 3, y + 21, width - 6);
    x += width;
  });
  doc.moveTo(LEFT, y + 30).lineTo(RIGHT, y + 30).strokeColor('#111').lineWidth(0.4).stroke();
  const street = person ? [person.street, person.number].filter(Boolean).join(', ') : '';
  const bottom = [
    ['Endereço', street, 220],
    ['Bairro', person?.district ?? '', 100],
    ['CEP', formatZip(person?.zipCode ?? null), 70],
    ['Município', person?.city ?? '', 100],
    ['UF', person?.state ?? '', 28],
    ['Fone', person?.phone ?? '', 41],
  ] as const;
  x = LEFT;
  bottom.forEach(([label, text, width], index) => {
    if (index > 0) doc.moveTo(x, y + 30).lineTo(x, y + height).strokeColor('#111').lineWidth(0.4).stroke();
    caption(doc, label, x + 3, y + 32);
    value(doc, text, x + 3, y + 41, width - 6);
    x += width;
  });
  return y + height;
}

function invoices(doc: Pdf, model: DanfeModel, y: number): number {
  const height = 32;
  frame(doc, LEFT, y, WIDTH, height);
  doc.font('Helvetica-Bold').fontSize(7).fillColor('#111').text('Fatura', LEFT + 3, y + 2, { lineBreak: false });
  const rows = model.invoices.length
    ? model.invoices.slice(0, 4)
    : [{ number: 'À vista', dueDate: formatDate(model.emittedAt), amount: model.productTotal }];
  const cell = WIDTH / rows.length;
  rows.forEach((invoice, index) => {
    const x = LEFT + cell * index;
    if (index > 0) doc.moveTo(x, y + 12).lineTo(x, y + height).stroke();
    doc.font('Helvetica').fontSize(6.5).fillColor('#111').text(
      `Nº ${invoice.number}    Venc. ${invoice.dueDate ?? ''}    Valor ${money(invoice.amount)}`,
      x + 4,
      y + 16,
      { width: cell - 8, lineBreak: false },
    );
  });
  return y + height;
}

function taxes(doc: Pdf, model: DanfeModel, y: number): number {
  const height = 46;
  frame(doc, LEFT, y, WIDTH, height);
  doc.font('Helvetica-Bold').fontSize(7).fillColor('#111').text('Cálculo do imposto', LEFT + 3, y + 2, { lineBreak: false });
  const top: Array<[string, string]> = [
    ['Base de cálculo do ICMS', money(model.icmsBase)],
    ['Valor do ICMS', money(model.icmsAmount)],
    ['Base de cálculo do ICMS ST', money('0')],
    ['Valor do ICMS ST', money('0')],
    ['Valor total dos produtos', money(model.productTotal)],
  ];
  const bottom: Array<[string, string]> = [
    ['Valor do frete', money(model.freightAmount)],
    ['Valor do seguro', money('0')],
    ['Desconto', money('0')],
    ['Outras despesas', money('0')],
    ['Valor do IPI', money('0')],
    ['Valor total da nota', money(model.productTotal)],
  ];
  drawCells(doc, top, LEFT, y + 12, WIDTH, 16);
  drawCells(doc, bottom, LEFT, y + 28, WIDTH, 18);
  return y + height;
}

function carrier(doc: Pdf, model: DanfeModel, y: number): number {
  const height = 58;
  frame(doc, LEFT, y, WIDTH, height);
  doc.font('Helvetica-Bold').fontSize(7).fillColor('#111').text('Transportador / Volumes', LEFT + 3, y + 2, { lineBreak: false });
  const freight = new Decimal(model.freightAmount || 0).gt(0) ? '0 - Emitente' : '9 - Sem frete';
  drawCells(
    doc,
    [
      ['Nome', model.carrierName ?? ''],
      ['Frete', freight],
      ['Código ANTT', ''],
      ['Placa', ''],
      ['UF', ''],
      ['CNPJ', ''],
    ],
    LEFT,
    y + 12,
    WIDTH,
    16,
  );
  drawCells(
    doc,
    [
      ['Endereço', ''],
      ['Município', ''],
      ['UF', ''],
      ['Inscrição estadual', ''],
    ],
    LEFT,
    y + 28,
    WIDTH,
    14,
  );
  drawCells(
    doc,
    [
      ['Quantidade', ''],
      ['Espécie', ''],
      ['Marca', ''],
      ['Numeração', ''],
      ['Peso bruto', ''],
      ['Peso líquido', ''],
    ],
    LEFT,
    y + 42,
    WIDTH,
    16,
  );
  return y + height;
}

function items(doc: Pdf, model: DanfeModel, y: number): number {
  const columns = [52, 150, 48, 28, 32, 24, 36, 42, 46, 40, 36, 25];
  const headers = ['Código', 'Descrição', 'NCM', 'CST', 'CFOP', 'UN', 'Qtde', 'Preço un.', 'Preço total', 'BC ICMS', 'Vl. ICMS', '% ICMS'];
  const source = model.items.length ? model.items : [];
  let cursor = drawItemHeader(doc, columns, headers, y);
  for (const item of source) {
    const cells = [
      item.code,
      item.name,
      item.ncm ?? '',
      item.cst ?? '',
      item.cfop ?? '',
      item.unit,
      quantity(item.quantity),
      money(item.unitPrice),
      money(item.lineTotal),
      money(item.icmsBase),
      money(item.icmsAmount),
      rate(item.icmsRate),
    ];
    doc.font('Helvetica').fontSize(6);
    const nameHeight = doc.heightOfString(item.name || ' ', { width: (columns[1] ?? 150) - 4 });
    const rowHeight = Math.max(12, nameHeight + 4);
    if (cursor + rowHeight > 800) {
      doc.addPage();
      cursor = drawItemHeader(doc, columns, headers, 24);
    }
    let x = LEFT;
    doc.font('Helvetica').fontSize(6).fillColor('#111');
    cells.forEach((cell, index) => {
      const column = columns[index] ?? 20;
      doc.text(cell, x + 2, cursor + 2, { width: column - 4 });
      x += column;
    });
    cursor += rowHeight;
    doc.moveTo(LEFT, cursor).lineTo(RIGHT, cursor).strokeColor('#d1d5db').lineWidth(0.3).stroke();
  }
  return cursor + 6;
}

function drawItemHeader(doc: Pdf, columns: number[], headers: string[], y: number): number {
  frame(doc, LEFT, y, WIDTH, 28);
  doc.font('Helvetica-Bold').fontSize(7).fillColor('#111').text('Itens da nota', LEFT + 3, y + 2, { lineBreak: false });
  let x = LEFT;
  doc.font('Helvetica-Bold').fontSize(5.5);
  headers.forEach((header, index) => {
    const column = columns[index] ?? 20;
    doc.text(header, x + 2, y + 14, { width: column - 3 });
    x += column;
  });
  return y + 30;
}

function services(doc: Pdf, y: number): number {
  const height = 28;
  frame(doc, LEFT, y, WIDTH, height);
  doc.font('Helvetica-Bold').fontSize(7).fillColor('#111').text('Cálculo do ISSQN', LEFT + 3, y + 2, { lineBreak: false });
  drawCells(
    doc,
    [
      ['Inscrição municipal', ''],
      ['Valor total dos serviços', money('0')],
      ['Base de cálculo do ISSQN', money('0')],
      ['Valor do ISSQN', money('0')],
    ],
    LEFT,
    y + 12,
    WIDTH,
    16,
  );
  return y + height;
}

function notes(doc: Pdf, model: DanfeModel, y: number): number {
  const text = additional(model);
  doc.font('Helvetica').fontSize(6.5);
  const textHeight = doc.heightOfString(text || ' ', { width: WIDTH * 0.68 - 8 });
  const height = Math.max(52, textHeight + 20);
  if (y + height > 820) {
    doc.addPage();
    y = 24;
  }
  frame(doc, LEFT, y, WIDTH * 0.68, height);
  frame(doc, LEFT + WIDTH * 0.68, y, WIDTH * 0.32, height);
  doc.font('Helvetica-Bold').fontSize(7).fillColor('#111').text('Dados adicionais', LEFT + 3, y + 2, { lineBreak: false });
  doc.font('Helvetica').fontSize(6.5).text(text, LEFT + 3, y + 14, { width: WIDTH * 0.68 - 8 });
  doc.font('Helvetica-Bold').fontSize(7).text('Reservado ao fisco', LEFT + WIDTH * 0.68 + 3, y + 2, { lineBreak: false });
  return y + height;
}

function footer(doc: Pdf, model: DanfeModel, y: number): void {
  let stampY = y + 10;
  if (stampY > 800) {
    doc.addPage();
    stampY = 24;
  }
  const stamp = `${formatDate(new Date())} ${formatTime(new Date())}`;
  doc.font('Helvetica').fontSize(6).fillColor('#444').text('Emitido pelo Kommex', LEFT, stampY, { lineBreak: false });
  doc.text(stamp, LEFT, stampY, { width: WIDTH, align: 'right', lineBreak: false });
  if (model.draft || !model.testDocument) return;
  doc.rect(LEFT, stampY + 12, WIDTH, 14).fill('#166534');
  doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(7).text(
    'Ambiente de HOMOLOGAÇÃO — documento sem valor fiscal',
    LEFT,
    stampY + 15,
    { width: WIDTH, align: 'center', lineBreak: false },
  );
}

function watermark(doc: Pdf): void {
  doc.save();
  doc.opacity(0.16);
  doc.fillColor('#6b7280').font('Helvetica-Bold').fontSize(42);
  doc.rotate(-32, { origin: [300, 460] });
  doc.text('SEM VALOR FISCAL', 40, 440, { lineBreak: false });
  doc.restore();
}

function noteNumber(model: DanfeModel): string {
  return model.draft ? 'PRÉVIA' : `Nº ${padNumber(model.number)}`;
}

function additional(model: DanfeModel): string {
  if (model.draft) {
    return [
      model.orderNumber ? `Pedido ${model.orderNumber}` : '',
      'Espelho para conferência. Não é uma NF-e autorizada pela SEFAZ.',
    ]
      .filter(Boolean)
      .join('\n');
  }
  const lines = [
    model.orderNumber ? `Pedido ${model.orderNumber}` : '',
    model.extra ?? '',
    model.testDocument ? 'Documento de teste. Não substitui uma NF-e autorizada pela SEFAZ.' : '',
    model.authorized && model.environment === 'HOMOLOGATION' && !model.testDocument
      ? 'NF-e emitida em ambiente de homologação, sem valor fiscal.'
      : '',
  ];
  return lines.filter(Boolean).join('\n');
}

function drawCells(
  doc: Pdf,
  cells: Array<[string, string]>,
  x: number,
  y: number,
  width: number,
  height: number,
): void {
  const cell = width / cells.length;
  cells.forEach(([label, text], index) => {
    const cursor = x + cell * index;
    if (index > 0) doc.moveTo(cursor, y).lineTo(cursor, y + height).strokeColor('#111').lineWidth(0.4).stroke();
    caption(doc, label, cursor + 2, y + 1);
    value(doc, text, cursor + 2, y + 8, cell - 4);
  });
}

function frame(doc: Pdf, x: number, y: number, width: number, height: number): void {
  doc.lineWidth(0.6).strokeColor('#111').rect(x, y, width, height).stroke();
}

function caption(doc: Pdf, text: string, x: number, y: number): void {
  doc.font('Helvetica').fontSize(5).fillColor('#444').text(text, x, y, { lineBreak: false });
}

function value(doc: Pdf, text: string, x: number, y: number, width: number): void {
  doc.font('Helvetica').fontSize(7).fillColor('#111').text(text, x, y, { width, height: 9, ellipsis: true, lineBreak: false });
}

function drawBarcode(doc: Pdf, key: string, x: number, y: number, width: number, height: number): void {
  const codes = encodeCode128C(key);
  const modules = codes.reduce((total, code) => total + (code === 106 ? 13 : 11), 0);
  const moduleWidth = width / modules;
  let cursor = x;
  doc.fillColor('#111');
  for (const code of codes) {
    const pattern = PATTERNS[code] ?? '';
    let bar = true;
    for (const digit of pattern) {
      const barWidth = Number(digit) * moduleWidth;
      if (bar) doc.rect(cursor, y, barWidth, height).fill();
      cursor += barWidth;
      bar = !bar;
    }
  }
}

function initials(name: string): string {
  const parts = name.split(/\s+/).filter((part) => part.length > 2).slice(0, 2);
  const letters = (parts.length ? parts : name.split(/\s+/)).map((part) => part[0] ?? '').join('');
  return letters.slice(0, 2).toUpperCase();
}

function addressLines(party: DanfeParty): string[] {
  const street = [party.street, party.number].filter(Boolean).join(', ');
  const city = [party.district, party.city, party.state].filter(Boolean).join(' - ');
  return [street, city, formatZip(party.zipCode), party.phone ? `Fone ${party.phone}` : ''].filter(Boolean);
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
  return value ?? '';
}

function formatZip(value: string | null): string {
  const digits = (value ?? '').replace(/\D/g, '');
  if (digits.length !== 8) return value ?? '';
  return digits.replace(/(\d{5})(\d{3})/, '$1-$2');
}

function money(amount: string | null): string {
  const fixed = new Decimal(amount && amount.trim() ? amount : 0).toFixed(2);
  const negative = fixed.startsWith('-');
  const [ints, frac] = fixed.replace('-', '').split('.');
  return `${negative ? '-' : ''}${(ints ?? '0').replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${frac ?? '00'}`;
}

function quantity(amount: string): string {
  return new Decimal(amount || 0).toFixed(2).replace('.', ',');
}

function rate(amount: string | null): string {
  if (!amount) return '0,00';
  return new Decimal(amount).toFixed(2).replace('.', ',');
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
