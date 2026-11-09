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
    expect(height).toBeGreaterThan(226);
    expect(height).toBeLessThan(700);
    const left = [...pdf.toString('latin1').matchAll(/1 0 0 1 ([\d.]+) [\d.-]+ Tm/g)].map((match) => Number(match[1]));
    expect(left.length).toBeGreaterThan(0);
    expect(Math.min(...left)).toBeGreaterThanOrEqual(16);
    expect(pdf.toString('latin1')).toContain('/PrintScaling /None');
    expect(pdf.toString('latin1')).toContain('/PickTrayByPDFSize true');
  });

  it('keeps a short slip portrait so the 80 mm roll does not stretch it', async () => {
    const pdf = await renderPaymentSlip({
      ...document,
      issuerDocument: null,
      issuerAddress: null,
      customerName: null,
      items: [{ name: 'Cimento', sku: null, quantity: 1, unitPrice: 45, discountAmount: 0, lineTotal: 45 }],
      total: 45,
      payments: [{ method: 'PIX', amount: 45 }],
      operatorName: 'Administrador',
    });
    const media = pdf.toString('latin1').match(/\/MediaBox\s*\[([^\]]+)\]/);
    const parts = (media?.[1] ?? '').trim().split(/\s+/).map(Number);
    const width = parts[2] ?? 0;
    const height = parts[3] ?? 0;
    const text = pdfText(pdf);

    expect(width).toBeGreaterThan(220);
    expect(width).toBeLessThan(230);
    expect(height).toBeGreaterThan(width);
    expect(height).toBeLessThan(500);
    expect(text).toContain('Cimento');
    expect(text).toContain('Pix');
    expect(text).not.toContain('Dinheiro');
    expect(text).not.toContain('Desconto');
  });
});
