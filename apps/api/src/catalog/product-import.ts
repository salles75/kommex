import { productKindSchema, productStatusSchema, productUnitSchema } from '@kommex/contracts';
import { HttpStatus } from '@nestjs/common';
import Decimal from 'decimal.js';
import { Workbook, type CellValue } from 'exceljs';

import { DomainError } from '../common/http';

const MAX_ROWS = 500;
const LIST_ROWS = 300;

export interface ProductImportRow {
  name: string;
  kind: 'PRODUCT' | 'SERVICE';
  status: 'ACTIVE' | 'INACTIVE';
  category: string | null;
  unit: 'UN' | 'PC' | 'CX' | 'KG' | 'G' | 'L' | 'ML' | 'M' | 'M2' | 'M3';
  price: string;
  costPrice: string | null;
  barcode: string | null;
}

const HEADER_FIELDS = {
  nome: 'name',
  name: 'name',
  tipo: 'kind',
  kind: 'kind',
  situacao: 'status',
  status: 'status',
  categoria: 'category',
  category: 'category',
  unidade: 'unit',
  unit: 'unit',
  preco: 'price',
  price: 'price',
  custo: 'cost',
  cost: 'cost',
  'codigo de barras': 'barcode',
  barcode: 'barcode',
} as const;

type ImportField = (typeof HEADER_FIELDS)[keyof typeof HEADER_FIELDS];

export function normalizeHeader(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function parseProductKind(value: string): 'PRODUCT' | 'SERVICE' | null {
  const key = normalizeHeader(value);
  if (key === 'produto' || key === 'product') return 'PRODUCT';
  if (key === 'servico' || key === 'service') return 'SERVICE';
  return null;
}

export function parseProductStatus(value: string): 'ACTIVE' | 'INACTIVE' | null {
  const key = normalizeHeader(value);
  if (key === 'a venda' || key === 'ativo' || key === 'active') return 'ACTIVE';
  if (key === 'fora de venda' || key === 'inativo' || key === 'inactive') return 'INACTIVE';
  return null;
}

export function parseImportMoney(value: string): string | null {
  const text = value.trim();
  if (!text) return null;
  const normalized = text.includes(',') ? text.replace(/\./g, '').replace(',', '.') : text;
  try {
    const decimal = new Decimal(normalized);
    if (!decimal.isFinite() || decimal.isNegative()) return null;
    return decimal.toDecimalPlaces(4, Decimal.ROUND_HALF_UP).toFixed(4);
  } catch {
    return null;
  }
}

function cellText(value: CellValue): string {
  if (value == null) return '';
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (typeof value === 'string') return value;
  if (value instanceof Date) return '';
  if (typeof value === 'object' && 'result' in value) return cellText(value.result as CellValue);
  if (typeof value === 'object' && 'richText' in value) {
    return value.richText.map((part) => part.text).join('');
  }
  if (typeof value === 'object' && 'text' in value && typeof value.text === 'string') return value.text;
  return '';
}

function listValidation(formula: string) {
  return {
    type: 'list' as const,
    allowBlank: true,
    formulae: [formula],
    showErrorMessage: true,
    errorStyle: 'stop' as const,
    errorTitle: 'Valor fora da lista',
    error: 'Escolha um valor da lista.',
  };
}

export async function buildProductTemplate(): Promise<{ fileName: string; contentBase64: string }> {
  const workbook = new Workbook();
  const sheet = workbook.addWorksheet('Produtos');
  sheet.columns = [
    { header: 'Nome', key: 'name', width: 36 },
    { header: 'Tipo', key: 'kind', width: 16 },
    { header: 'Situação', key: 'status', width: 18 },
    { header: 'Categoria', key: 'category', width: 22 },
    { header: 'Unidade', key: 'unit', width: 14 },
    { header: 'Preço', key: 'price', width: 14 },
    { header: 'Custo', key: 'cost', width: 14 },
    { header: 'Código de barras', key: 'barcode', width: 22 },
  ];
  sheet.getRow(1).font = { bold: true };
  for (let row = 2; row <= LIST_ROWS; row += 1) {
    sheet.getCell(`B${row}`).dataValidation = listValidation('"Produto,Serviço"');
    sheet.getCell(`C${row}`).dataValidation = listValidation('"À venda,Fora de venda"');
    sheet.getCell(`E${row}`).dataValidation = listValidation('"UN,PC,CX,KG,G,L,ML,M,M2,M3"');
  }
  const help = workbook.addWorksheet('Instruções');
  help.getColumn(1).width = 88;
  [
    'Preencha a aba Produtos. A primeira linha é o cabeçalho.',
    'Tipo: Produto ou Serviço.',
    'Situação: À venda ou Fora de venda.',
    'Unidade: UN, PC, CX, KG, G, L, ML, M, M2 ou M3.',
    'Preço e custo usam vírgula ou ponto. O custo pode ficar vazio.',
    'Esta planilha não lança saldo de estoque.',
    'NCM, peso, medidas e observações ficam na edição do produto.',
  ].forEach((line, index) => {
    help.getCell(index + 1, 1).value = line;
  });
  const buffer = Buffer.from((await workbook.xlsx.writeBuffer()) as ArrayBuffer);
  return { fileName: 'modelo-produtos.xlsx', contentBase64: buffer.toString('base64') };
}

export async function readProductImport(content: Buffer): Promise<ProductImportRow[]> {
  const workbook = new Workbook();
  try {
    await workbook.xlsx.load(content as never);
  } catch {
    throw new DomainError(
      'A planilha não pôde ser lida. Use o modelo em Excel.',
      HttpStatus.BAD_REQUEST,
    );
  }
  const sheet = workbook.getWorksheet('Produtos') ?? workbook.worksheets[0];
  if (!sheet) {
    throw new DomainError('A planilha está vazia.', HttpStatus.BAD_REQUEST);
  }

  const columns = new Map<number, ImportField>();
  sheet.getRow(1).eachCell((cell, column) => {
    const field = HEADER_FIELDS[normalizeHeader(cellText(cell.value)) as keyof typeof HEADER_FIELDS];
    if (field) columns.set(column, field);
  });
  const present = new Set(columns.values());
  const missing = ['name', 'kind', 'status', 'unit', 'price'].filter((field) => !present.has(field as ImportField));
  if (missing.length > 0) {
    throw new DomainError(
      'Use o modelo de planilha. Faltam colunas obrigatórias: Nome, Tipo, Situação, Unidade e Preço.',
      HttpStatus.BAD_REQUEST,
    );
  }

  const rows: ProductImportRow[] = [];
  const barcodes = new Map<string, number>();
  const problems: string[] = [];
  let filled = 0;
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const values: Partial<Record<ImportField, string>> = {};
    columns.forEach((field, column) => {
      values[field] = cellText(row.getCell(column).value).trim();
    });
    if (Object.values(values).every((value) => !value)) return;
    filled += 1;
    if (filled > MAX_ROWS) return;
    const line = readImportLine(rowNumber, values, barcodes, problems);
    if (line) rows.push(line);
  });
  if (filled > MAX_ROWS) problems.push(`A planilha passa de ${MAX_ROWS} produtos.`);
  if (problems.length > 0) {
    throw new DomainError(problems.slice(0, 8).join(' '), HttpStatus.BAD_REQUEST);
  }
  if (rows.length === 0) {
    throw new DomainError('A planilha não tem produtos para cadastrar.', HttpStatus.BAD_REQUEST);
  }
  return rows;
}

function readImportLine(
  rowNumber: number,
  values: Partial<Record<ImportField, string>>,
  barcodes: Map<string, number>,
  problems: string[],
): ProductImportRow | null {
  const name = values.name ?? '';
  const kind = parseProductKind(values.kind ?? '');
  const status = parseProductStatus(values.status ?? '');
  const unit = (values.unit ?? '').toUpperCase();
  const price = parseImportMoney(values.price ?? '');
  const cost = values.cost ? parseImportMoney(values.cost) : null;
  const category = values.category?.trim() || null;
  const barcode = values.barcode?.trim() || null;
  const issues: string[] = [];

  if (name.length < 2 || name.length > 160) issues.push('nome com 2 a 160 caracteres');
  if (!kind || !productKindSchema.safeParse(kind).success) issues.push('tipo Produto ou Serviço');
  if (!status || !productStatusSchema.safeParse(status).success) issues.push('situação À venda ou Fora de venda');
  if (!productUnitSchema.safeParse(unit).success) issues.push('unidade da lista');
  if (!price) issues.push('preço válido');
  if (values.cost && !cost) issues.push('custo válido');
  if (category && category.length > 120) issues.push('categoria com até 120 caracteres');
  if (barcode && barcode.length > 80) issues.push('código de barras com até 80 caracteres');
  if (barcode) {
    const previous = barcodes.get(barcode);
    if (previous) issues.push(`código de barras repetido na linha ${previous}`);
    else barcodes.set(barcode, rowNumber);
  }
  const parsedUnit = productUnitSchema.safeParse(unit);
  if (issues.length > 0 || !kind || !status || !price || !parsedUnit.success) {
    problems.push(`Linha ${rowNumber}: ${issues.join(', ')}.`);
    return null;
  }
  return {
    name,
    kind,
    status,
    category,
    unit: parsedUnit.data,
    price,
    costPrice: cost,
    barcode,
  };
}
