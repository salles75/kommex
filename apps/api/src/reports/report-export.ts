import { sql } from 'drizzle-orm';

import type { DatabaseService } from '../database/database.service';
import {
  MOVEMENT_LABEL,
  brazilianDate,
  brazilianDateTime,
  fileDate,
  formatDocument,
  integerText,
  moneyText,
  percentText,
  quantityText,
  type ReportDocument,
  type ReportFile,
} from './report-document';
import { renderReportWorkbook } from './report-excel';
import { renderReportPdf } from './report-pdf';
import { loadAbcReport, loadSalesReport, loadStockReport } from './report-queries';

type Format = 'xlsx' | 'pdf';

interface Company {
  name: string;
  document: string | null;
  place: string | null;
}

export async function exportSalesReport(
  database: DatabaseService,
  organizationId: string,
  from: string,
  to: string,
  format: Format,
): Promise<ReportFile> {
  const [company, report] = await Promise.all([
    loadCompany(database, organizationId),
    loadSalesReport(database, organizationId, from, to),
  ]);
  const days = report.byDay.filter((row) => row.orders > 0);
  return render(format, {
    identity: identity(company, 'Relatório financeiro', from, to, [
      'Entram vendas confirmadas, reservadas, em separação ou enviadas.',
      'O cancelamento aparece só no indicador próprio e não compõe o faturamento.',
      'A comissão é o valor vendido no período vezes o percentual gravado na pessoa.',
    ]),
    kpis: [
      { label: 'Faturamento', value: moneyText(report.total) },
      { label: 'Vendas', value: integerText(report.confirmedCount) },
      { label: 'Ticket médio', value: report.averageTicket == null ? '—' : moneyText(report.averageTicket) },
      { label: 'Canceladas', value: integerText(report.canceledCount) },
    ],
    tables: [
      {
        name: 'Por dia',
        empty: 'Nenhuma venda confirmada neste período.',
        columns: [
          { header: 'Dia', width: 18 },
          { header: 'Pedidos', width: 14, kind: 'integer', align: 'right', total: true },
          { header: 'Total', width: 18, kind: 'money', align: 'right', total: true },
        ],
        rows: days.map((row) => [brazilianDate(row.day), row.orders, row.total]),
      },
      {
        name: 'Por funcionário',
        empty: 'Nenhuma venda com funcionário neste período.',
        columns: [
          { header: 'Funcionário', width: 32 },
          { header: 'Pedidos', width: 14, kind: 'integer', align: 'right', total: true },
          { header: 'Vendas', width: 18, kind: 'money', align: 'right', total: true },
          { header: 'Comissão %', width: 14, kind: 'percent', align: 'right' },
          { header: 'Comissão', width: 18, kind: 'money', align: 'right', total: true },
        ],
        rows: report.bySeller.map((row) => [
          row.sellerName,
          row.orders,
          row.sales,
          row.commissionPercent === 0 ? null : row.commissionPercent,
          row.commissionPercent === 0 ? null : row.commission,
        ]),
      },
    ],
    fileBase: `financeiro-${fileDate(from)}-a-${fileDate(to)}`,
    orientation: 'portrait',
  });
}

export async function exportStockReport(
  database: DatabaseService,
  organizationId: string,
  from: string,
  to: string,
  format: Format,
): Promise<ReportFile> {
  const [company, report] = await Promise.all([
    loadCompany(database, organizationId),
    loadStockReport(database, organizationId, from, to),
  ]);
  return render(format, {
    identity: identity(company, 'Relatório de estoque', from, to, [
      'A quantidade é o saldo de agora. Entradas e saídas respeitam o período.',
      'Movimento positivo é entrada. Movimento negativo é saída.',
      'Abaixo do mínimo usa o saldo atual e não gera compra nem transferência.',
    ]),
    kpis: [
      { label: 'Quantidade agora', value: quantityText(report.quantity) },
      { label: 'Produtos com saldo', value: integerText(report.productCount) },
      { label: 'Entradas', value: quantityText(report.inbound) },
      { label: 'Saídas', value: quantityText(report.outbound) },
      { label: 'Movimento', value: quantityText(report.net) },
    ],
    tables: [
      {
        name: 'Por tipo de movimento',
        empty: 'Nenhum movimento neste período.',
        columns: [
          { header: 'Tipo', width: 28 },
          { header: 'Entrou', width: 16, kind: 'quantity', align: 'right', total: true },
          { header: 'Saiu', width: 16, kind: 'quantity', align: 'right', total: true },
        ],
        rows: report.byType.map((row) => [MOVEMENT_LABEL[row.type] ?? row.type, row.inbound, row.outbound]),
      },
      {
        name: 'Por produto',
        empty: 'Nenhum produto ativo, com saldo ou com movimento neste período.',
        columns: [
          { header: 'Produto', width: 36 },
          { header: 'SKU', width: 18 },
          { header: 'Saldo agora', width: 16, kind: 'quantity', align: 'right', total: true },
          { header: 'Entrou', width: 14, kind: 'quantity', align: 'right', total: true },
          { header: 'Saiu', width: 14, kind: 'quantity', align: 'right', total: true },
          { header: 'Movimento', width: 16, kind: 'quantity', align: 'right', total: true },
        ],
        rows: report.rows.map((row) => [row.name, row.sku, row.quantity, row.inbound, row.outbound, row.net]),
      },
      {
        name: 'Abaixo do mínimo',
        empty: 'Nenhum produto está abaixo do mínimo.',
        columns: [
          { header: 'Produto', width: 36 },
          { header: 'SKU', width: 18 },
          { header: 'Saldo', width: 14, kind: 'quantity', align: 'right' },
          { header: 'Mínimo', width: 14, kind: 'quantity', align: 'right' },
        ],
        rows: report.belowMinimum.map((row) => [row.name, row.sku, row.quantity, row.minimumStock]),
      },
    ],
    fileBase: `estoque-${fileDate(from)}-a-${fileDate(to)}`,
    orientation: 'landscape',
  });
}

export async function exportAbcReport(
  database: DatabaseService,
  organizationId: string,
  query: {
    from: string;
    to: string;
    warehouseId?: string;
    seller?: string;
    category?: string;
    brand?: string;
    channel?: string;
    metric?: 'value' | 'quantity';
  },
  format: Format,
): Promise<ReportFile> {
  const [company, report] = await Promise.all([
    loadCompany(database, organizationId),
    loadAbcReport(database, organizationId, query),
  ]);
  const warehouse = report.options.warehouses.find((item) => item.id === report.warehouseId)?.name ?? 'Todos';
  const seller = !report.seller
    ? 'Todos'
    : report.seller === 'none'
      ? 'Sem vendedor'
      : report.options.sellers.find((item) => item.id === report.seller)?.name ?? 'Vendedor selecionado';
  const channel = report.options.channels.find((item) => item.id === report.channel)?.label ?? 'Todos';
  const metric = report.metric === 'quantity' ? 'Quantidade vendida' : 'Valor vendido';
  return render(format, {
    identity: identity(company, 'Curva ABC de produtos', report.from, report.to, [
      `Classificação por ${metric.toLowerCase()}. Classe A até 80%, B até 95% e C o restante.`,
      `Depósito: ${warehouse}. Vendedor: ${seller}. Canal: ${channel}.`,
      `Categoria: ${report.category ?? 'Todas'}. Marca: ${report.brand ?? 'Todas'}.`,
      'Entram produtos de vendas confirmadas. Rascunho e cancelamento ficam de fora.',
    ]),
    kpis: [
      { label: 'Produtos', value: integerText(report.productCount) },
      { label: 'Valor', value: moneyText(report.total) },
      { label: 'Quantidade', value: quantityText(report.quantity) },
      ...report.classes.map((item) => ({
        label: `Classe ${item.class}`,
        value: `${percentText(item.share)} · ${integerText(item.products)}`,
      })),
    ],
    tables: [
      {
        name: 'Produtos',
        empty: 'Nenhuma venda confirmada neste período.',
        columns: [
          { header: 'Classe', width: 12, align: 'left' },
          { header: 'Produto', width: 34 },
          { header: 'SKU', width: 16 },
          { header: 'Categoria', width: 18 },
          { header: 'Marca', width: 16 },
          { header: 'Quantidade', width: 14, kind: 'quantity', align: 'right', total: true },
          { header: 'Valor', width: 16, kind: 'money', align: 'right', total: true },
          { header: 'Parte', width: 12, kind: 'percent', align: 'right' },
          { header: 'Acumulado', width: 14, kind: 'percent', align: 'right' },
        ],
        rows: report.rows.map((row) => [
          row.class,
          row.name,
          row.sku,
          row.category,
          row.brand,
          row.quantity,
          row.total,
          row.share,
          row.cumulative,
        ]),
      },
    ],
    fileBase: `curva-abc-${fileDate(report.from)}-a-${fileDate(report.to)}`,
    orientation: 'landscape',
  });
}

function identity(
  company: Company,
  title: string,
  from: string,
  to: string,
  notes: string[],
): ReportDocument['identity'] {
  return {
    company: company.name,
    document: formatDocument(company.document),
    place: company.place,
    title,
    period: `${brazilianDate(from)} a ${brazilianDate(to)}`,
    issuedAt: brazilianDateTime(),
    notes,
  };
}

function render(format: Format, document: ReportDocument): Promise<ReportFile> {
  return format === 'pdf' ? renderReportPdf(document) : renderReportWorkbook(document);
}

async function loadCompany(database: DatabaseService, organizationId: string): Promise<Company> {
  const result = await database.db.execute<{
    name: string;
    document: string | null;
    city: string | null;
    state: string | null;
  }>(sql`
    select name, document, city, state
    from organizations
    where id = ${organizationId}
  `);
  const row = result.rows[0];
  const place = [row?.city, row?.state].filter(Boolean).join('/');
  return {
    name: row?.name ?? 'Kommex',
    document: row?.document ?? null,
    place: place || null,
  };
}
