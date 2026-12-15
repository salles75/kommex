import { describe, expect, it } from 'vitest';

import { montarPagamentos, resumoPagamento } from './pagamento-pdv';

describe('resumoPagamento', () => {
  it('covers a split tender and gives change only from cash', () => {
    expect(resumoPagamento(50, 20, 0, 30).coberto).toBe(true);
    expect(resumoPagamento(50, 20, 0, 30).trocoCents).toBe(0);
    const change = resumoPagamento(50, 60, 0, 0);
    expect(change.coberto).toBe(true);
    expect(change.trocoCents).toBe(1000);
    expect(resumoPagamento(50, 0, 0, 60).coberto).toBe(false);
    expect(resumoPagamento(50, 0, 0, 60).excede).toBe(true);
    expect(resumoPagamento(50, 10, 0, 0).faltaCents).toBe(4000);
    expect(resumoPagamento(50, 0, 0, 0).coberto).toBe(false);
  });

  it('keeps the card authorization only when a card amount exists', () => {
    expect(montarPagamentos('20,00', '30,00', '', 'NSU123')).toEqual([
      { forma: 'DINHEIRO', valor: 20 },
      { forma: 'CARTAO', valor: 30, autorizacao: 'NSU123' },
    ]);
    expect(montarPagamentos('10', '', '', 'NSU123')).toEqual([{ forma: 'DINHEIRO', valor: 10 }]);
    expect(montarPagamentos('', '30,00', '', '', 'DEBITO')).toEqual([{ forma: 'CARTAO', valor: 30, cartao: 'DEBITO' }]);
  });
});
