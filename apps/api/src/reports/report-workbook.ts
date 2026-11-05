import { Workbook } from 'exceljs';

import type { DatabaseService } from '../database/database.service';
import { loadCommissions, loadReplenishment, loadSalesCharts, loadSalesDay } from './report-queries';

function moneyColumn(sheet: ReturnType<Workbook['addWorksheet']>, column: number) {
  sheet.getColumn(column).numFmt = '#,##0.00';
}

export async function buildReportsWorkbook(
  database: DatabaseService,
  organizationId: string,
  date: string,
  span: 1 | 7 = 1,
): Promise<{ fileName: string; contentBase64: string }> {
  const [sales, commissions, replenishment, charts] = await Promise.all([
    loadSalesDay(database, organizationId, date, span),
    loadCommissions(database, organizationId, date),
    loadReplenishment(database, organizationId),
    loadSalesCharts(database, organizationId, date),
  ]);
  const workbook = new Workbook();

  const day = workbook.addWorksheet('Vendas do dia');
  day.columns = [
    { header: 'Dia', width: 16 },
    { header: 'Até', width: 16 },
    { header: 'Confirmadas', width: 16 },
    { header: 'Canceladas', width: 16 },
    { header: 'Total', width: 16 },
    { header: 'Ticket médio', width: 16 },
    { header: 'Período anterior', width: 18 },
    { header: 'Variação %', width: 14 },
  ];
  day.addRow([
    sales.from,
    sales.to,
    sales.confirmedCount,
    sales.canceledCount,
    sales.total,
    sales.averageTicket,
    sales.previousTotal,
    sales.changePercent,
  ]);
  day.getRow(1).font = { bold: true };
  moneyColumn(day, 5);
  moneyColumn(day, 6);
  moneyColumn(day, 7);

  const sellers = workbook.addWorksheet('Comissões');
  sellers.columns = [
    { header: 'Vendedor', width: 28 },
    { header: 'Vendas', width: 16 },
    { header: 'Percentual', width: 14 },
    { header: 'Comissão', width: 16 },
  ];
  commissions.forEach((row) => sellers.addRow([row.sellerName, row.sales, row.commissionPercent, row.commission]));
  sellers.getRow(1).font = { bold: true };
  moneyColumn(sellers, 2);
  moneyColumn(sellers, 4);

  const stock = workbook.addWorksheet('Abaixo do mínimo');
  stock.columns = [
    { header: 'Produto', width: 36 },
    { header: 'SKU', width: 18 },
    { header: 'Saldo', width: 14 },
    { header: 'Mínimo', width: 14 },
  ];
  replenishment.forEach((row) => stock.addRow([row.name, row.sku, row.quantity, row.minimumStock]));
  stock.getRow(1).font = { bold: true };

  const series = workbook.addWorksheet('Vendas por dia');
  series.columns = [
    { header: 'Dia', width: 16 },
    { header: 'Total', width: 16 },
  ];
  charts.salesByDay.forEach((row) => series.addRow([row.day, row.total]));
  series.getRow(1).font = { bold: true };
  moneyColumn(series, 2);

  const categories = workbook.addWorksheet('Vendas por categoria');
  categories.columns = [
    { header: 'Categoria', width: 28 },
    { header: 'Total', width: 16 },
  ];
  charts.salesByCategory.forEach((row) => categories.addRow([row.category, row.total]));
  categories.getRow(1).font = { bold: true };
  moneyColumn(categories, 2);

  const buffer = Buffer.from(await workbook.xlsx.writeBuffer() as ArrayBuffer);
  return { fileName: `relatorios-${date}.xlsx`, contentBase64: buffer.toString('base64') };
}
