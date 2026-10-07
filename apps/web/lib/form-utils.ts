import type { CreateCustomerRequest, CreateProductRequest } from '@/lib/contract-types';

export function onlyDigits(value: string): string {
  return value.replace(/\D/g, '');
}

export function maskDocument(value: string): string {
  const digits = onlyDigits(value).slice(0, 14);
  if (digits.length <= 11) {
    return digits
      .replace(/^(\d{3})(\d)/, '$1.$2')
      .replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3')
      .replace(/\.(\d{3})(\d)/, '.$1-$2');
  }
  return digits
    .replace(/^(\d{2})(\d)/, '$1.$2')
    .replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d)/, '.$1/$2')
    .replace(/(\d{4})(\d)/, '$1-$2');
}

export function maskPhone(value: string): string {
  const digits = onlyDigits(value).slice(0, 11);
  if (digits.length <= 10) {
    return digits.replace(/^(\d{2})(\d)/, '($1) $2').replace(/(\d{4})(\d)/, '$1-$2');
  }
  return digits.replace(/^(\d{2})(\d)/, '($1) $2').replace(/(\d{5})(\d)/, '$1-$2');
}

export function maskZipCode(value: string): string {
  return onlyDigits(value)
    .slice(0, 8)
    .replace(/^(\d{5})(\d)/, '$1-$2');
}

export function maskCurrency(value: string): string {
  const digits = onlyDigits(value);
  if (!digits) return '';
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(Number(digits) / 100);
}

export function parseCurrency(value: string): number | undefined {
  return parseLocalizedDecimal(value);
}

export function parseLocalizedDecimal(
  value: string,
  options: { allowNegative?: boolean } = {},
): number | undefined {
  const cleaned = value.trim().replace(/[^\d,.\-+]/g, '');
  if (!cleaned || !/\d/.test(cleaned)) return undefined;
  const sign = cleaned.startsWith('-') ? '-' : '';
  if (sign && !options.allowNegative) return undefined;
  const unsigned = cleaned.replace(/[+-]/g, '');
  const commas = unsigned.match(/,/g)?.length ?? 0;
  const dots = unsigned.match(/\./g)?.length ?? 0;
  let normalized: string;

  if (commas && dots) {
    const decimalSeparator = unsigned.lastIndexOf(',') > unsigned.lastIndexOf('.') ? ',' : '.';
    const thousandsSeparator = decimalSeparator === ',' ? '.' : ',';
    normalized = unsigned.replaceAll(thousandsSeparator, '').replace(decimalSeparator, '.');
  } else if (commas === 1) {
    normalized = unsigned.replace(',', '.');
  } else if (commas > 1) {
    return undefined;
  } else if (dots === 1) {
    const fractionLength = unsigned.length - unsigned.lastIndexOf('.') - 1;
    if (fractionLength === 3) return undefined;
    normalized = unsigned;
  } else if (dots > 1) {
    return undefined;
  } else {
    normalized = unsigned;
  }

  if (!/^\d+(\.\d+)?$/.test(normalized)) return undefined;
  const parsed = Number(`${sign}${normalized}`);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export function optionalText(value: FormDataEntryValue | null): string | undefined {
  const text = String(value ?? '').trim();
  return text || undefined;
}

export function optionalNumber(value: FormDataEntryValue | null): number | undefined {
  const text = String(value ?? '').trim();
  if (!text) return undefined;
  return parseLocalizedDecimal(text);
}

export function unmask(value: FormDataEntryValue | null): string | undefined {
  const digits = onlyDigits(String(value ?? ''));
  return digits || undefined;
}

export function composeLocationCode(...parts: Array<string | null | undefined>): string {
  return parts
    .map((part) => String(part ?? '').trim())
    .filter(Boolean)
    .join('-');
}

export type CustomerPayload = CreateCustomerRequest;
export type ProductPayload = CreateProductRequest;
