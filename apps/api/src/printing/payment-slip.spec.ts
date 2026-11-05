import type { PrintDocument } from '@kommex/contracts';

import { renderPaymentSlip } from './payment-slip';

const document: PrintDocument = {
  kind: 'RECEIPT',
  title: 'Cupom sem valor fiscal',
  paper: 'THERMAL_80',
  copies: 1,
  printerName: null,
  systemName: null,
  issuerName: 'Kommex Alimentos Ltda',
  issuerDocument: '99999999000191',
  issuerAddress: 'Rua das Flores, 100',
  customerName: 'Balcao',
  customerDocument: null,
  number: '1042',
  issuedAt: '2026-11-04T16:00:00.000Z',
  items: [
    {
      name: 'Arroz tipo 1 com embalagem comprida demais para uma linha',
      sku: null,
      quantity: 2,
      unitPrice: 5,
      discountAmount: 0,
      lineTotal: 10,
    },
  ],
  discountTotal: 0,
  surchargeTotal: 0,
  operatorName: null,
  total: 10,
  payments: [
    { method: 'CASH', amount: 10 },
    { method: 'PIX', amount: 0 },
    { method: 'CARD', amount: 0 },
  ],
  changeAmount: 0,
  fiscalStatus: null,
  fiscalNumber: null,
  fiscalProtocol: null,
  note: 'Obrigado, volte sempre!',
};

function pdfText(pdf: Buffer): string {
  const raw = pdf.toString('latin1');
  return [...raw.matchAll(/<([0-9A-Fa-f]+)>/g)]
    .map((match) => Buffer.from(match[1] ?? '', 'hex').toString('latin1'))
    .join('');
}

describe('nota para pagamento', () => {
  it('prints only the filled lines and keeps the page as tall as the slip', async () => {
    const pdf = await renderPaymentSlip(document);
    const text = pdfText(pdf);
    const media = pdf.toString('latin1').match(/\/MediaBox\s*\[([^\]]+)\]/);
    const height = Number(media?.[1]?.trim().split(/\s+/).pop());

    expect(pdf.toString('latin1').startsWith('%PDF')).toBe(true);
    expect(text).toContain('Cupom sem valor fiscal');
    expect(text).toContain('Venda');
    expect(text).toContain('1042');
    expect(text).toContain('Arroz tipo 1 com embalagem comprida demais para uma linha');
    expect(text).toContain('Dinheiro');
    expect(text).toContain('Obrigado, volte sempre!');
    expect(text).not.toContain('Pix');
    expect(text).not.toContain('Cartão');
    expect(text).not.toContain('Desconto');
    expect(text).not.toContain('Acréscimo');
    expect(text).not.toContain('Troco');
    expect(height).toBeGreaterThan(80);
    expect(height).toBeLessThan(700);
  });
});
