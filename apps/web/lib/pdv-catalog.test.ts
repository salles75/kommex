import { describe, expect, it } from 'vitest';

import { findProduto, indexProdutos, lerConsultaLocal } from './pdv-catalog';
import type { ProductView } from '@/lib/types';

const product = {
  id: '1',
  name: 'Xiclete Hortelã',
  sku: 'XIC-1',
  code: null,
  barcode: '7891000000001',
  price: 2.5,
  active: true,
} as ProductView;

const cola = {
  id: '2',
  name: 'Coca-Cola 2L',
  sku: 'COCA-2L',
  code: null,
  barcode: '7894900011517',
  price: 9,
  active: true,
} as ProductView;

describe('findProduto', () => {
  it('resolves a barcode from the memory index', () => {
    indexProdutos([product]);
    expect(findProduto('7891000000001')?.id).toBe('1');
    expect(findProduto('XIC-1')?.name).toBe('Xiclete Hortelã');
    expect(findProduto('')).toBeUndefined();
  });
});

describe('lerConsultaLocal', () => {
  it('returns the single barcode match and keeps a name search as a list', () => {
    indexProdutos([product, cola]);
    const scan = lerConsultaLocal('7891000000001');
    expect(scan.produtoUnico?.id).toBe('1');
    expect(scan.resultados).toHaveLength(1);

    const named = lerConsultaLocal('chiclete');
    expect(named.produtoUnico).toBeNull();
    expect(named.resultados.map((item) => item.id)).toContain('1');

    const partial = lerConsultaLocal('78910000');
    expect(partial.produtoUnico).toBeNull();
  });

  it('keeps quantity and refuses a barcode shared by two products', () => {
    const copy = { ...product, id: '3', sku: 'XIC-2' } as ProductView;
    indexProdutos([product, copy]);
    const shared = lerConsultaLocal('3*7891000000001');
    expect(shared.quantidade).toBe('3');
    expect(shared.produtoUnico).toBeNull();
    expect(shared.resultados).toHaveLength(2);

    const waiting = lerConsultaLocal('*3');
    expect(waiting.quantidade).toBe('3');
    expect(waiting.texto).toBe('');
    expect(waiting.produtoUnico).toBeNull();
  });
});
