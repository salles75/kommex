import PDFDocument from 'pdfkit';

import {
  columnTotal,
  displayValue,
  type ReportDocument,
  type ReportFile,
  type ReportTable,
} from './report-document';

const PAGE = {
  portrait: { width: 595.28, height: 841.89 },
  landscape: { width: 841.89, height: 595.28 },
} as const;

const BAND = '#0F3D3E';
const TEAL = '#0F766E';
const INK = '#102A2B';
const MUTED = '#5C6B6C';
const LINE = '#D7E0DF';
const STRIPE = '#F4F8F7';
const CREAM = '#F7F5F0';
const CLASS_FILL = { A: '#D1FAE5', B: '#FEF3C7', C: '#E2E8F0' } as const;

type Pdf = InstanceType<typeof PDFDocument>;

export function renderReportPdf(document: ReportDocument): Promise<ReportFile> {
  const page = PAGE[document.orientation];
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: [page.width, page.height], margin: 0, bufferPages: true });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => {
      const buffer = Buffer.concat(chunks);
      resolve({
        fileName: `${document.fileBase}.pdf`,
        contentType: 'application/pdf',
        contentBase64: buffer.toString('base64'),
      });
    });
    doc.on('error', reject);
    draw(doc, document, page.width, page.height);
    const range = doc.bufferedPageRange();
    for (let index = 0; index < range.count; index += 1) {
      doc.switchToPage(range.start + index);
      drawFooter(doc, document, page.width, page.height, index + 1, range.count);
    }
    doc.end();
  });
}

function draw(doc: Pdf, document: ReportDocument, width: number, height: number): void {
  let y = drawBanner(doc, document, width, document.identity.title);
  y = drawKpis(doc, document, width, y);
  y = drawNotes(doc, document, width, height, y);
  document.tables.forEach((table) => {
    y = drawTable(doc, document, table, width, height, y);
  });
}

function drawBanner(doc: Pdf, document: ReportDocument, width: number, title: string): number {
  doc.rect(0, 0, width, 86).fill(BAND);
  doc.rect(0, 86, width, 4).fill('#C4A574');
  doc.fillColor('#D7F3EF').font('Helvetica').fontSize(8).text('KOMMEX', 32, 14, { lineBreak: false });
  doc.fillColor('#F7FFFE').font('Helvetica-Bold').fontSize(16).text(title, 32, 28, {
    width: width - 64,
    lineBreak: false,
  });
  const company = [document.identity.company, document.identity.document, document.identity.place]
    .filter(Boolean)
    .join('   ·   ');
  doc.fillColor('#D7F3EF').font('Helvetica').fontSize(8).text(company, 32, 50, {
    width: width - 64,
    lineBreak: false,
  });
  doc.text(`${document.identity.period}      Emitido em ${document.identity.issuedAt}`, 32, 64, {
    width: width - 64,
    lineBreak: false,
  });
  return 106;
}

function drawKpis(doc: Pdf, document: ReportDocument, width: number, y: number): number {
  if (document.kpis.length === 0) return y;
  const perRow = document.kpis.length > 4 ? 3 : document.kpis.length;
  const gap = 8;
  const boxWidth = (width - 64 - gap * (perRow - 1)) / perRow;
  for (let start = 0; start < document.kpis.length; start += perRow) {
    const row = document.kpis.slice(start, start + perRow);
    row.forEach((kpi, index) => {
      const x = 32 + index * (boxWidth + gap);
      doc.roundedRect(x, y, boxWidth, 48, 6).fill(index % 2 === 0 ? CREAM : STRIPE);
      doc.rect(x, y, 3, 48).fill(TEAL);
      doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(7).text(kpi.label.toUpperCase(), x + 12, y + 8, {
        width: boxWidth - 20,
        lineBreak: false,
      });
      doc.fillColor(INK).font('Helvetica-Bold').fontSize(12).text(kpi.value, x + 12, y + 24, {
        width: boxWidth - 20,
        lineBreak: false,
      });
    });
    y += 56;
  }
  return y + 6;
}

function drawNotes(doc: Pdf, document: ReportDocument, width: number, height: number, y: number): number {
  document.identity.notes.forEach((note) => {
    y = ensure(doc, document, width, height, y, 16);
    doc.fillColor(MUTED).font('Helvetica').fontSize(8).text(note, 32, y, { width: width - 64 });
    y = doc.y + 3;
  });
  return y + 6;
}

function drawTable(
  doc: Pdf,
  document: ReportDocument,
  table: ReportTable,
  width: number,
  height: number,
  y: number,
): number {
  y = ensure(doc, document, width, height, y, 72, true);
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(12).text(table.name, 32, y, { lineBreak: false });
  doc.rect(32, y + 16, 36, 2).fill('#C4A574');
  y += 26;
  const widths = columnWidths(table, width - 64);
  y = drawTableHeader(doc, table, widths, y);
  if (table.rows.length === 0) {
    doc.fillColor(MUTED).font('Helvetica-Oblique').fontSize(9).text(table.empty, 32, y + 6, { lineBreak: false });
    return y + 28;
  }
  table.rows.forEach((row, rowIndex) => {
    const rowHeight = measureRow(doc, table, row, widths);
    y = ensure(doc, document, width, height, y, rowHeight, false, (top) => drawTableHeader(doc, table, widths, top));
    if (rowIndex % 2 === 1) doc.rect(32, y, width - 64, rowHeight).fill(STRIPE);
    let x = 32;
    row.forEach((value, index) => {
      const column = table.columns[index]!;
      const text = displayValue(value, column.kind);
      const classFill = column.header === 'Classe' && (value === 'A' || value === 'B' || value === 'C')
        ? CLASS_FILL[value]
        : null;
      if (classFill) {
        const pillTop = y + Math.max(4, (rowHeight - 14) / 2);
        doc.roundedRect(x + 6, pillTop, 16, 14, 3).fill(classFill);
        doc.fillColor(INK).font('Helvetica-Bold').fontSize(8).text(text, x + 6, pillTop + 3, {
          width: 16,
          align: 'center',
          lineBreak: false,
        });
      } else {
        doc.fillColor(INK).font('Helvetica').fontSize(8).text(text, x + 4, y + 5, {
          width: widths[index]! - 8,
          align: column.align ?? (column.kind && column.kind !== 'text' ? 'right' : 'left'),
        });
      }
      x += widths[index]!;
    });
    doc.moveTo(32, y + rowHeight).lineTo(width - 32, y + rowHeight).strokeColor(LINE).lineWidth(0.4).stroke();
    y += rowHeight;
  });
  const totals = table.columns.map((column, index) => columnTotal(column, table.rows, index));
  if (totals.some((value) => value != null)) {
    y = ensure(doc, document, width, height, y, 20);
    doc.rect(32, y, width - 64, 20).fill(BAND);
    let x = 32;
    table.columns.forEach((column, index) => {
      const total = totals[index];
      const text = index === 0 ? 'Total' : total == null ? '' : displayValue(total, column.kind);
      doc.fillColor('#F7FFFE').font('Helvetica-Bold').fontSize(8).text(text, x + 4, y + 6, {
        width: widths[index]! - 8,
        align: index === 0 ? 'left' : 'right',
        lineBreak: false,
      });
      x += widths[index]!;
    });
    y += 20;
  }
  return y + 16;
}

function drawTableHeader(doc: Pdf, table: ReportTable, widths: number[], y: number): number {
  const headerHeight = 18;
  doc.rect(32, y, widths.reduce((sum, width) => sum + width, 0), headerHeight).fill(TEAL);
  let x = 32;
  table.columns.forEach((column, index) => {
    doc.fillColor('#F7FFFE').font('Helvetica-Bold').fontSize(7.5).text(column.header.toUpperCase(), x + 4, y + 5, {
      width: widths[index]! - 8,
      align: column.align ?? (column.kind && column.kind !== 'text' ? 'right' : 'left'),
      lineBreak: false,
    });
    x += widths[index]!;
  });
  return y + headerHeight;
}

function measureRow(doc: Pdf, table: ReportTable, row: ReportTable['rows'][number], widths: number[]): number {
  doc.font('Helvetica').fontSize(8);
  const tallest = row.reduce<number>((max, value, index) => {
    const column = table.columns[index]!;
    const height = doc.heightOfString(displayValue(value, column.kind), { width: widths[index]! - 8 });
    return Math.max(max, height);
  }, 10);
  return Math.max(18, Math.ceil(tallest + 8));
}

function columnWidths(table: ReportTable, available: number): number[] {
  const weight = table.columns.reduce((sum, column) => sum + column.width, 0);
  return table.columns.map((column) => (column.width / weight) * available);
}

function ensure(
  doc: Pdf,
  document: ReportDocument,
  width: number,
  height: number,
  y: number,
  needed: number,
  newSection = false,
  after?: (top: number) => number,
): number {
  const fits = y + needed <= height - 36;
  if (!newSection && fits) return y;
  if (newSection && fits && y < height - 120) return y;
  doc.addPage({ size: [width, height], margin: 0 });
  const top = drawBanner(doc, document, width, document.identity.title);
  return after ? after(top) : top;
}

function drawFooter(doc: Pdf, document: ReportDocument, width: number, height: number, page: number, pages: number): void {
  doc.moveTo(32, height - 28).lineTo(width - 32, height - 28).strokeColor(LINE).lineWidth(0.6).stroke();
  const column = (width - 64) / 3;
  doc.fillColor(MUTED).font('Helvetica').fontSize(7);
  doc.text(document.identity.company, 32, height - 20, { width: column, lineBreak: false });
  doc.text(document.identity.period, 32 + column, height - 20, { width: column, align: 'center', lineBreak: false });
  doc.text(`Página ${page} de ${pages}`, 32 + column * 2, height - 20, { width: column, align: 'right', lineBreak: false });
}
