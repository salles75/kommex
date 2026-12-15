import { describe, expect, it } from 'vitest';

import { comandoDeBalcao } from './pdv-comando';
import { atalhoDispara } from './shortcuts';

describe('atalhos', () => {
  it('deixa a tecla de função passar mesmo com o cursor num campo', () => {
    expect(atalhoDispara('F5', true)).toBe(true);
    expect(atalhoDispara('1', true)).toBe(false);
    expect(atalhoDispara('1', false)).toBe(true);
  });

  it('lê quantidade antes do código e guarda a do próximo item', () => {
    expect(comandoDeBalcao('3*789')).toEqual({ tipo: 'busca', texto: '789', quantidade: '3' });
    expect(comandoDeBalcao('*5')).toEqual({ tipo: 'quantidade', quantidade: '5' });
    expect(comandoDeBalcao('arroz', '5')).toEqual({ tipo: 'busca', texto: 'arroz', quantidade: '5' });
  });
});
