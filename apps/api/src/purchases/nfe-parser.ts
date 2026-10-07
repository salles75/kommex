import { isValidBrazilianDocument, type ProductUnit } from '@kommex/contracts';
import Decimal from 'decimal.js';
import { DomainError } from '../common/http';
import { money } from '../common/numeric';

export interface ParsedNfeItem {
  itemNumber: number;
  sku: string;
  barcode: string | null;
  name: string;
  ncm: string | null;
  unit: ProductUnit;
  quantity: number;
  unitCost: number;
  lineTotal: number;
}

export interface ParsedNfe {
  accessKey: string;
  number: string;
  series: string;
  issuedAt: string | null;
  supplierDocument: string;
  supplierName: string;
  supplierStateRegistration: string | null;
  items: ParsedNfeItem[];
}

const UNIT_MAP: Record<string, ProductUnit> = {
  UN: 'UN',
  UND: 'UN',
  UNID: 'UN',
  UNI: 'UN',
  PC: 'PC',
  PCS: 'PC',
  CX: 'CX',
  KG: 'KG',
  KILO: 'KG',
  G: 'G',
  GR: 'G',
  L: 'L',
  LT: 'L',
  ML: 'ML',
  M: 'M',
  M2: 'M2',
  M3: 'M3',
};

function decodeXml(value: string): string {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function extractAttribute(xml: string, tag: string, attr: string): string | null {
  const open = xml.match(new RegExp(`<(?:[\\w-]+:)?${tag}\\b([^>]*)>`, 'i'));
  if (!open?.[1]) {
    return null;
  }
  const quoted =
    open[1].match(new RegExp(`\\b${attr}\\s*=\\s*"([^"]+)"`, 'i')) ??
    open[1].match(new RegExp(`\\b${attr}\\s*=\\s*'([^']+)'`, 'i'));
  return quoted?.[1] ? decodeXml(quoted[1].trim()) : null;
}

function extractText(xml: string, tag: string): string | null {
  const match = xml.match(
    new RegExp(`<(?:[\\w-]+:)?${tag}\\b[^>]*>([\\s\\S]*?)</(?:[\\w-]+:)?${tag}>`, 'i'),
  );
  if (!match?.[1]) {
    return null;
  }
  return decodeXml(match[1].replace(/<[^>]+>/g, '').trim()) || null;
}

function extractBlocks(xml: string, tag: string): string[] {
  return (
    xml.match(new RegExp(`<(?:[\\w-]+:)?${tag}\\b[^>]*>[\\s\\S]*?</(?:[\\w-]+:)?${tag}>`, 'gi')) ??
    []
  );
}

export function onlyDigits(value: string): string {
  return value.replace(/\D/g, '');
}

export function isUsableGtin(value: string | null | undefined): boolean {
  if (!value) {
    return false;
  }
  const normalized = value.trim().toUpperCase();
  if (
    !normalized ||
    normalized === 'SEM GTIN' ||
    normalized === 'NONE' ||
    normalized === 'SEMGTIN'
  ) {
    return false;
  }
  const digits = onlyDigits(normalized);
  return digits.length >= 8 && !/^0+$/.test(digits);
}

function parseDecimal(value: string | null, field: string): number {
  if (!value) {
    throw new DomainError(`NF-e item is missing ${field}`);
  }
  const parsed = Number(value.replace(',', '.'));
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new DomainError(`NF-e item has an invalid ${field}`);
  }
  return parsed;
}

function mapUnit(value: string | null): ProductUnit {
  if (!value) {
    return 'UN';
  }
  return UNIT_MAP[value.trim().toUpperCase()] ?? 'UN';
}

function normalizeNcm(value: string | null): string | null {
  if (!value) {
    return null;
  }
  const digits = onlyDigits(value);
  return /^\d{8}$/.test(digits) ? digits : null;
}

function resolveAccessKey(xml: string): string {
  const infId = extractAttribute(xml, 'infNFe', 'Id') ?? '';
  const stripped = infId.replace(/^NFe/i, '');
  const fromId = onlyDigits(stripped);
  const fromProtocol = onlyDigits(extractText(xml, 'chNFe') ?? '');
  const accessKey = fromId.length === 44 ? fromId : fromProtocol;
  if (accessKey.length !== 44) {
    throw new DomainError('NF-e access key must contain 44 digits');
  }
  return accessKey;
}

function parseIssuedAt(value: string | null): string | null {
  if (!value) {
    return null;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function parseNfeXml(xml: string): ParsedNfe {
  const document = xml.replace(/^\uFEFF/, '').trim();
  if (!extractBlocks(document, 'infNFe').length && !extractBlocks(document, 'NFe').length) {
    throw new DomainError('The file is not a valid NF-e XML');
  }

  const infNfe = extractBlocks(document, 'infNFe')[0] ?? document;
  const emit = extractBlocks(infNfe, 'emit')[0] ?? infNfe;
  const supplierDocument = onlyDigits(extractText(emit, 'CNPJ') ?? extractText(emit, 'CPF') ?? '');
  const supplierName = extractText(emit, 'xNome');
  if (!isValidBrazilianDocument(supplierDocument) || !supplierName) {
    throw new DomainError('NF-e XML is missing supplier identification');
  }

  const items = extractBlocks(infNfe, 'det').map((block, index) => {
    const sku = (extractText(block, 'cProd') ?? '').trim().slice(0, 80);
    const name = (extractText(block, 'xProd') ?? '').trim().slice(0, 160);
    if (!sku || name.length < 2) {
      throw new DomainError(`NF-e item ${index + 1} is missing product code or name`);
    }
    const gtin = extractText(block, 'cEAN') ?? extractText(block, 'cEANTrib');
    const quantity = parseDecimal(extractText(block, 'qCom'), 'quantity');
    const unitCost = parseDecimal(extractText(block, 'vUnCom'), 'unitCost');
    const lineTotalRaw = extractText(block, 'vProd');
    const lineTotal = lineTotalRaw
      ? parseDecimal(lineTotalRaw, 'lineTotal')
      : money(new Decimal(quantity).mul(unitCost)).toNumber();
    if (quantity <= 0) {
      throw new DomainError(`NF-e item ${index + 1} must have a positive quantity`);
    }
    const itemNumber = Number(extractAttribute(block, 'det', 'nItem') ?? index + 1);
    return {
      itemNumber: Number.isFinite(itemNumber) && itemNumber > 0 ? itemNumber : index + 1,
      sku,
      barcode: isUsableGtin(gtin) ? onlyDigits(gtin ?? '') : null,
      name,
      ncm: normalizeNcm(extractText(block, 'NCM')),
      unit: mapUnit(extractText(block, 'uCom')),
      quantity,
      unitCost,
      lineTotal,
    };
  });

  if (!items.length) {
    throw new DomainError('NF-e XML does not contain any items');
  }

  return {
    accessKey: resolveAccessKey(document),
    number: extractText(infNfe, 'nNF') ?? '0',
    series: extractText(infNfe, 'serie') ?? '1',
    issuedAt: parseIssuedAt(extractText(infNfe, 'dhEmi') ?? extractText(infNfe, 'dEmi')),
    supplierDocument,
    supplierName: supplierName.slice(0, 160),
    supplierStateRegistration: extractText(emit, 'IE'),
    items,
  };
}
