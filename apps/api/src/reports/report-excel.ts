import { Workbook, type Worksheet } from 'exceljs';

import {
  columnTotal,
  type ReportColumn,
  type ReportDocument,
  type ReportFile,
  type ReportTable,
} from './report-document';

const BAND = 'FF0F3D3E';
const TEAL = 'FF0F766E';
const GOLD = 'FFC4A574';
const INK = 'FF102A2B';
const MUTED = 'FF5C6B6C';
const LINE = 'FFD7E0DF';
const STRIPE = 'FFF4F8F7';
const CREAM = 'FFF7F5F0';
const CLASS_FILL = { A: 'FFD1FAE5', B: 'FFFEF3C7', C: 'FFE2E8F0' } as const;
const COVER_COLUMNS = 8;

export async function renderReportWorkbook(document: ReportDocument): Promise<ReportFile> {
  const workbook = new Workbook();
  workbook.creator = 'Kommex';
  workbook.created = new Date();
  workbook.title = document.identity.title;
  workbook.subject = `${document.identity.company} · ${document.identity.period}`;

  addCover(workbook, document);
  document.tables.forEach((table) => addTable(workbook, document, table));

  const buffer = Buffer.from((await workbook.xlsx.writeBuffer()) as ArrayBuffer);
  return {
    fileName: `${document.fileBase}.xlsx`,
    contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    contentBase64: buffer.toString('base64'),
  };
}

function addCover(workbook: Workbook, document: ReportDocument): void {
  const sheet = workbook.addWorksheet('Capa', {
    properties: { tabColor: { argb: TEAL }, showGridLines: false },
    pageSetup: { ...pageSetup(COVER_COLUMNS * 16), fitToPage: true, fitToWidth: 1, fitToHeight: 1 },
    views: [{ showGridLines: false }],
  });
  for (let column = 1; column <= COVER_COLUMNS; column += 1) sheet.getColumn(column).width = 16;
  banner(sheet, COVER_COLUMNS, document.identity.title, companyLine(document), periodLine(document));

  const perRow = Math.min(4, Math.max(1, document.kpis.length));
  document.kpis.forEach((kpi, index) => {
    const band = Math.floor(index / perRow);
    const labelRowNumber = 6 + band * 3;
    const valueRowNumber = labelRowNumber + 1;
    const start = (index % perRow) * 2 + 1;
    sheet.mergeCells(labelRowNumber, start, labelRowNumber, start + 1);
    sheet.mergeCells(valueRowNumber, start, valueRowNumber, start + 1);
    const label = sheet.getCell(labelRowNumber, start);
    const value = sheet.getCell(valueRowNumber, start);
    label.value = kpi.label.toUpperCase();
    value.value = kpi.value;
    for (const cell of [label, value]) {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: index % 2 === 0 ? CREAM : STRIPE } };
      cell.border = border();
      cell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1, wrapText: true };
    }
    label.font = { name: 'Calibri', size: 9, bold: true, color: { argb: MUTED } };
    value.font = { name: 'Calibri', size: 16, bold: true, color: { argb: INK } };
    sheet.getRow(labelRowNumber).height = 18;
    sheet.getRow(valueRowNumber).height = 30;
  });

  const bands = Math.ceil(document.kpis.length / perRow);
  let row = 6 + bands * 3;
  document.identity.notes.forEach((note) => {
    sheet.mergeCells(row, 1, row, COVER_COLUMNS);
    const cell = sheet.getCell(row, 1);
    cell.value = note;
    cell.font = { name: 'Calibri', size: 11, color: { argb: MUTED } };
    cell.alignment = { vertical: 'middle', wrapText: true };
    sheet.getRow(row).height = Math.min(36, Math.max(18, Math.ceil(note.length / 100) * 16));
    row += 1;
  });

  row += 1;
  sheet.mergeCells(row, 1, row, COVER_COLUMNS);
  const contentsTitle = sheet.getCell(row, 1);
  contentsTitle.value = 'Neste arquivo';
  contentsTitle.font = { name: 'Calibri', size: 13, bold: true, color: { argb: INK } };
  contentsTitle.alignment = { vertical: 'middle' };
  sheet.getRow(row).height = 22;
  row += 1;
  writeCoverHeader(sheet, row, 'Planilha', 'Registros');
  row += 1;
  document.tables.forEach((table, index) => {
    sheet.mergeCells(row, 1, row, 5);
    sheet.mergeCells(row, 6, row, COVER_COLUMNS);
    const name = sheet.getCell(row, 1);
    const count = sheet.getCell(row, 6);
    name.value = table.name;
    count.value = table.rows.length;
    count.numFmt = '#,##0';
    for (const cell of [name, count]) {
      cell.font = { name: 'Calibri', size: 11, color: { argb: INK } };
      cell.alignment = { vertical: 'middle', indent: 1 };
      cell.border = border();
      if (index % 2 === 1) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: STRIPE } };
    }
    count.alignment = { vertical: 'middle', horizontal: 'right', indent: 1 };
    count.font = { name: 'Calibri', size: 11, bold: true, color: { argb: INK } };
    sheet.getRow(row).height = 20;
    row += 1;
  });
  sheet.pageSetup.printArea = `A1:H${row}`;
  footer(sheet, document);
}

function addTable(workbook: Workbook, document: ReportDocument, table: ReportTable): void {
  const contentWidth = table.columns.reduce((sum, column) => sum + column.width, 0);
  const sheet = workbook.addWorksheet(safeSheetName(table.name), {
    properties: { tabColor: { argb: TEAL }, showGridLines: false },
    pageSetup: {
      ...pageSetup(contentWidth),
      printTitlesRow: '1:5',
    },
    views: [{ state: 'frozen', ySplit: 5, showGridLines: false }],
  });
  table.columns.forEach((column, index) => {
    const excelColumn = sheet.getColumn(index + 1);
    excelColumn.width = column.width;
    excelColumn.numFmt = numberFormat(column.kind);
  });
  banner(sheet, table.columns.length, table.name, companyLine(document), periodLine(document));
  const header = sheet.getRow(5);
  header.height = 22;
  table.columns.forEach((column, index) => {
    const cell = header.getCell(index + 1);
    cell.value = column.header;
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: TEAL } };
    cell.alignment = { vertical: 'middle', horizontal: column.align ?? (column.kind && column.kind !== 'text' ? 'right' : 'left'), indent: 1 };
    cell.border = border();
  });

  if (table.rows.length === 0) {
    sheet.mergeCells(6, 1, 6, table.columns.length);
    const cell = sheet.getCell(6, 1);
    cell.value = table.empty;
    cell.font = { name: 'Calibri', size: 11, italic: true, color: { argb: MUTED } };
    cell.alignment = { vertical: 'middle', indent: 1 };
    sheet.getRow(6).height = 24;
  } else {
    table.rows.forEach((row, rowIndex) => {
      const excelRow = sheet.getRow(rowIndex + 6);
      excelRow.height = 20;
      row.forEach((value, columnIndex) => {
        const column = table.columns[columnIndex]!;
        const cell = excelRow.getCell(columnIndex + 1);
        cell.value = value == null || value === '' ? '—' : value;
        cell.font = { name: 'Calibri', size: 10, color: { argb: INK } };
        cell.alignment = {
          vertical: 'middle',
          horizontal: column.align ?? (column.kind && column.kind !== 'text' ? 'right' : 'left'),
          indent: 1,
        };
        cell.border = border();
        if (rowIndex % 2 === 1) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: STRIPE } };
        if (column.header === 'Classe' && (value === 'A' || value === 'B' || value === 'C')) {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: CLASS_FILL[value] } };
          cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: INK } };
        }
      });
    });
    const totalRowNumber = table.rows.length + 6;
    const hasTotal = table.columns.some((column, index) => columnTotal(column, table.rows, index) != null);
    if (hasTotal) {
      const totalRow = sheet.getRow(totalRowNumber);
      totalRow.height = 22;
      table.columns.forEach((column, index) => {
        const cell = totalRow.getCell(index + 1);
        const total = columnTotal(column, table.rows, index);
        cell.value = index === 0 ? 'Total' : total;
        cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BAND } };
        cell.alignment = {
          vertical: 'middle',
          horizontal: index === 0 ? 'left' : 'right',
          indent: 1,
        };
        cell.border = border();
      });
    }
    sheet.autoFilter = {
      from: { row: 5, column: 1 },
      to: { row: 5 + table.rows.length, column: table.columns.length },
    };
  }
  footer(sheet, document);
}

function banner(sheet: Worksheet, columns: number, title: string, company: string, period: string): void {
  sheet.mergeCells(1, 1, 1, columns);
  sheet.mergeCells(2, 1, 2, columns);
  sheet.mergeCells(3, 1, 3, columns);
  const titleCell = sheet.getCell(1, 1);
  const companyCell = sheet.getCell(2, 1);
  const periodCell = sheet.getCell(3, 1);
  titleCell.value = title;
  companyCell.value = company;
  periodCell.value = period;
  titleCell.font = { name: 'Calibri', size: 18, bold: true, color: { argb: 'FFF7FFFE' } };
  companyCell.font = { name: 'Calibri', size: 11, color: { argb: 'FFD7F3EF' } };
  periodCell.font = { name: 'Calibri', size: 10, color: { argb: 'FFD7F3EF' } };
  for (const cell of [titleCell, companyCell, periodCell]) {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BAND } };
    cell.alignment = { vertical: 'middle', indent: 1, wrapText: true };
  }
  for (let column = 1; column <= columns; column += 1) {
    sheet.getCell(4, column).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: GOLD } };
  }
  sheet.getRow(1).height = 28;
  sheet.getRow(2).height = 18;
  sheet.getRow(3).height = 18;
  sheet.getRow(4).height = 5;
}

function writeCoverHeader(sheet: Worksheet, row: number, left: string, right: string): void {
  sheet.mergeCells(row, 1, row, 5);
  sheet.mergeCells(row, 6, row, COVER_COLUMNS);
  const name = sheet.getCell(row, 1);
  const count = sheet.getCell(row, 6);
  name.value = left;
  count.value = right;
  for (const cell of [name, count]) {
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: TEAL } };
    cell.alignment = { vertical: 'middle', indent: 1 };
    cell.border = border();
  }
  count.alignment = { vertical: 'middle', horizontal: 'right', indent: 1 };
  sheet.getRow(row).height = 20;
}

function footer(sheet: Worksheet, document: ReportDocument): void {
  sheet.headerFooter.oddFooter = `&L${document.identity.company}&C${document.identity.period}&RPágina &P de &N`;
}

function companyLine(document: ReportDocument): string {
  return [document.identity.company, document.identity.document, document.identity.place].filter(Boolean).join('   ·   ');
}

function periodLine(document: ReportDocument): string {
  return `${document.identity.period}      Emitido em ${document.identity.issuedAt}`;
}

function pageSetup(contentWidth: number) {
  const wide = contentWidth > 80;
  return {
    paperSize: 9,
    orientation: wide ? 'landscape' as const : 'portrait' as const,
    horizontalCentered: true,
    margins: { left: 0.45, right: 0.45, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.25 },
    ...(wide
      ? { fitToPage: true, fitToWidth: 1, fitToHeight: 0 }
      : { fitToPage: false, scale: 100 }),
  };
}

function numberFormat(kind: ReportColumn['kind']): string {
  if (kind === 'money') return '"R$" #,##0.00';
  if (kind === 'quantity') return '#,##0.####;[Red]-#,##0.####';
  if (kind === 'integer') return '#,##0';
  if (kind === 'percent') return '0.00"%"';
  return '@';
}

function border() {
  const edge = { style: 'thin' as const, color: { argb: LINE } };
  return { top: edge, left: edge, bottom: edge, right: edge };
}

function safeSheetName(name: string): string {
  const cleaned = name.replace(/[\\/?*[\]:]/g, ' ').trim();
  return cleaned.slice(0, 31) || 'Relatório';
}
