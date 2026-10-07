import { describe, expect, it } from 'vitest';

import { productSectionSignals } from './product-readiness';

const empty = {
  name: '',
  kind: 'PRODUCT',
  barcode: '',
  price: '',
  costPrice: '',
  markupPercent: '',
  ncm: '',
  trackStock: true,
  grossWeight: '',
  netWeight: '',
};

describe('productSectionSignals', () => {
  it('asks for the name and the sale price before the item can be sold', () => {
    const signals = productSectionSignals(empty);
    expect(signals.find((item) => item.id === 'identificacao')?.tone).toBe('needed');
    expect(signals.find((item) => item.id === 'precos')?.tone).toBe('needed');
  });

  it('warns that the cashier scanner needs a barcode on a physical product', () => {
    const signal = productSectionSignals({
      ...empty,
      name: 'Arroz 5kg',
      price: '10',
    }).find((item) => item.id === 'identificacao');
    expect(signal?.tone).toBe('later');
    expect(signal?.note).toMatch(/leitor/);
  });

  it('tells the purchase flow when cost and markup will own the sale price', () => {
    const signal = productSectionSignals({
      ...empty,
      name: 'Arroz 5kg',
      price: '10',
      costPrice: '8',
      markupPercent: '50',
    }).find((item) => item.id === 'precos');
    expect(signal?.tone).toBe('ready');
    expect(signal?.note).toMatch(/Atualizar pelo markup/);
  });

  it('refuses a net weight above the gross weight', () => {
    const signal = productSectionSignals({
      ...empty,
      name: 'Arroz 5kg',
      price: '10',
      grossWeight: '1',
      netWeight: '2',
    }).find((item) => item.id === 'logistica');
    expect(signal?.tone).toBe('needed');
  });

  it('treats a service as something that does not move stock', () => {
    const stock = productSectionSignals({
      ...empty,
      name: 'Instalação',
      kind: 'SERVICE',
      price: '80',
    }).find((item) => item.id === 'estoque');
    expect(stock?.note).toMatch(/não baixa estoque/);
  });
});
