import { describe, expect, it } from 'vitest';

import {
  codigoEndereco,
  composeLocationCode,
  maskCurrency,
  maskDocument,
  maskPhone,
  maskZipCode,
  parseCurrency,
  parseLocalizedDecimal,
  unmask,
} from './form-utils';

describe('form visual helpers', () => {
  it('formats and strips CPF/CNPJ without changing payload digits', () => {
    expect(maskDocument('12345678901')).toBe('123.456.789-01');
    expect(maskDocument('12345678000199')).toBe('12.345.678/0001-99');
    expect(unmask('12.345.678/0001-99')).toBe('12345678000199');
  });

  it('formats phone and CEP', () => {
    expect(maskPhone('11987654321')).toBe('(11) 98765-4321');
    expect(maskZipCode('01310930')).toBe('01310-930');
  });

  it('builds warehouse codes from aisle / rack / shelf', () => {
    expect(composeLocationCode('A', '01', '01')).toBe('A-01-01');
    expect(composeLocationCode('A', '', '02', 'B')).toBe('A-02-B');
  });

  it('builds the shelf label from rua, bloco, prateleira and nível', () => {
    expect(codigoEndereco('01', 'A', '03', '2')).toBe('RUA-01-A-03-N2');
    expect(codigoEndereco('RUA-01', 'A', '3', 'N2')).toBe('RUA-01-A-03-N2');
    expect(codigoEndereco('2', '', '', '')).toBe('RUA-02');
  });

  it('round-trips visual currency', () => {
    const formatted = maskCurrency('123456');
    expect(formatted).toContain('1.234,56');
    expect(parseCurrency(formatted)).toBe(1234.56);
  });

  it('parses explicit Brazilian and API decimal formats without guessing ambiguous input', () => {
    expect(parseLocalizedDecimal('1.234,56')).toBe(1234.56);
    expect(parseLocalizedDecimal('1234,56')).toBe(1234.56);
    expect(parseLocalizedDecimal('1234.56')).toBe(1234.56);
    expect(parseLocalizedDecimal('1.234')).toBeUndefined();
    expect(parseLocalizedDecimal('-10,50')).toBeUndefined();
    expect(parseLocalizedDecimal('-10,50', { allowNegative: true })).toBe(-10.5);
  });
});
