import { describe, expect, it } from 'vitest';

import { montarCupomNfce } from './impressao-service';

describe('montarCupomNfce', () => {
  it('lists the sale, the NFC-e return and the paper cut', () => {
    const cupom = montarCupomNfce(
      {
        issuerName: 'Mercado Central',
        number: 'PV-000010',
        items: [{ name: 'Arroz Tipo 1', quantity: 2, lineTotal: 19.9 }],
        total: 19.9,
        payments: [{ method: 'CASH', amount: 20 }],
        changeAmount: 0.1,
      },
      {
        series: '100',
        number: 12,
        accessKey: '35261100000000000000651000000000121000000012',
        protocol: '135260000000001',
        authorized: true,
      },
    );

    expect(cupom).toContain('Arroz Tipo 1');
    expect(cupom).toContain('TOTAL');
    expect(cupom).toContain('serie 100');
    expect(cupom).toContain('000000012');
    expect(cupom).toContain('3526 1100');
    expect(cupom.charCodeAt(0)).toBe(0x1b);
    expect(cupom.endsWith('\x1d\x56\x00')).toBe(true);
  });
});
