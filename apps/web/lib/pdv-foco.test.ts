import { describe, expect, it } from 'vitest';

import { focoAposLeitura } from './pdv-foco';

describe('foco depois da leitura', () => {
  it('volta para a busca quando o item é comum', () => {
    expect(focoAposLeitura({ unit: 'UN', price: 10 }, false)).toBe('busca');
  });

  it('pede quantidade para unidade de peso ou volume', () => {
    expect(focoAposLeitura({ unit: 'KG', price: 8 }, false)).toBe('quantidade');
    expect(focoAposLeitura({ unit: 'KG', price: 8 }, true)).toBe('busca');
  });

  it('pede o preço quando a tabela não tem valor', () => {
    expect(focoAposLeitura({ unit: 'UN', price: 0 }, false)).toBe('preco');
    expect(focoAposLeitura({ unit: 'KG', price: null }, true)).toBe('preco');
  });
});
