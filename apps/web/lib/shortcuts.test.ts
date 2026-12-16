import { describe, expect, it } from 'vitest';

import { comandoDeBalcao } from './pdv-comando';
import { atalhoDispara, teclaSegueOControle } from './shortcuts';

describe('atalhos', () => {
  it('deixa a tecla de função passar mesmo com o cursor num campo', () => {
    expect(atalhoDispara('F5', true)).toBe(true);
    expect(atalhoDispara('1', true)).toBe(false);
    expect(atalhoDispara('1', false)).toBe(true);
  });

  it('deixa o botão e o campo com a tecla nativa e segura a grade', () => {
    const button = { tagName: 'BUTTON', id: 'pagar', isContentEditable: false, getAttribute: () => null };
    const linha = { tagName: 'TR', id: 'pdv-linha-1', isContentEditable: false, getAttribute: () => null };
    const quantidade = {
      tagName: 'INPUT',
      id: 'pdv-qty',
      isContentEditable: false,
      getAttribute: () => null,
    };
    expect(teclaSegueOControle('Enter', button)).toBe(true);
    expect(teclaSegueOControle('d', button)).toBe(true);
    expect(teclaSegueOControle('F2', button)).toBe(false);
    expect(teclaSegueOControle('d', linha)).toBe(false);
    expect(teclaSegueOControle('Enter', quantidade)).toBe(false);
    expect(teclaSegueOControle('ArrowDown', { tagName: 'BODY', id: '', isContentEditable: false, getAttribute: () => null })).toBe(true);
  });

  it('lê quantidade antes do código e guarda a do próximo item', () => {
    expect(comandoDeBalcao('3*789')).toEqual({ tipo: 'busca', texto: '789', quantidade: '3' });
    expect(comandoDeBalcao('*5')).toEqual({ tipo: 'quantidade', quantidade: '5' });
    expect(comandoDeBalcao('arroz', '5')).toEqual({ tipo: 'busca', texto: 'arroz', quantidade: '5' });
  });
});
