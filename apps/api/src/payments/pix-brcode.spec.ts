import Decimal from 'decimal.js';

import { buildPixBrCode, crc16, maskPixKey, normalizePixKey, parsePixAmount } from './pix-brcode';

describe('PIX BR Code', () => {
  it('uses the CRC-16/CCITT-FALSE check value', () => {
    expect(crc16('123456789')).toBe('29B1');
  });

  it('builds a charge for the registered key and the sale amount', () => {
    const payload = buildPixBrCode({
      key: '11144477735',
      merchantName: 'Integrify',
      merchantCity: 'São Paulo',
      amount: new Decimal('15.5'),
      txid: 'VENDA123',
    });
    expect(payload.startsWith('000201')).toBe(true);
    expect(payload).toContain('BR.GOV.BCB.PIX');
    expect(payload).toContain('11144477735');
    expect(payload).toContain('540515.50');
    expect(payload).toContain('SAO PAULO');
    expect(payload).toContain('0508VENDA123');
    expect(payload.slice(-4)).toBe(crc16(payload.slice(0, -4)));
  });

  it('parses a Brazilian amount without binary floating point', () => {
    expect(parsePixAmount('1.234,50').toFixed(2)).toBe('1234.50');
    expect(parsePixAmount('10,5').toFixed(2)).toBe('10.50');
  });

  it('normalizes the key to the form the bank expects', () => {
    expect(normalizePixKey('PHONE', '(11) 98888-7777')).toBe('+5511988887777');
    expect(normalizePixKey('EMAIL', 'Caixa@Loja.com')).toBe('caixa@loja.com');
    expect(maskPixKey('caixa@loja.com')).toBe('ca***@loja.com');
    expect(maskPixKey('11144477735')).toBe('***7735');
  });
});
