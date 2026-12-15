import { parseLocalizedDecimal } from '@/lib/form-utils';

export type FormaPagamento = 'DINHEIRO' | 'CARTAO' | 'PIX';

export interface PagamentoFechamento {
  forma: FormaPagamento;
  valor: number;
  autorizacao?: string;
  cartao?: 'CREDITO' | 'DEBITO';
}

export interface ResumoPagamento {
  recebidoCents: number;
  totalCents: number;
  faltaCents: number;
  trocoCents: number;
  excede: boolean;
  coberto: boolean;
}

export function valorInformado(value: string): number {
  const parsed = parseLocalizedDecimal(value);
  return parsed != null && parsed > 0 ? parsed : 0;
}

export function resumoPagamento(total: number, dinheiro: number, cartao: number, pix: number): ResumoPagamento {
  const totalCents = Math.round(total * 100);
  const dinheiroCents = Math.round(dinheiro * 100);
  const cartaoCents = Math.round(cartao * 100);
  const pixCents = Math.round(pix * 100);
  const recebidoCents = dinheiroCents + pixCents + cartaoCents;
  const excede = pixCents + cartaoCents > totalCents;
  const faltaCents = Math.max(totalCents - recebidoCents, 0);
  const trocoCents = !excede && recebidoCents > totalCents ? recebidoCents - totalCents : 0;
  return {
    recebidoCents,
    totalCents,
    faltaCents,
    trocoCents,
    excede,
    coberto: recebidoCents > 0 && !excede && faltaCents === 0,
  };
}

export function montarPagamentos(
  dinheiro: string,
  cartao: string,
  pix: string,
  autorizacao: string,
  cartaoTipo: 'CREDITO' | 'DEBITO' = 'CREDITO',
): PagamentoFechamento[] {
  const linhas: PagamentoFechamento[] = [];
  const cash = valorInformado(dinheiro);
  const card = valorInformado(cartao);
  const pixValor = valorInformado(pix);
  const nsu = autorizacao.trim();
  if (cash > 0) linhas.push({ forma: 'DINHEIRO', valor: cash });
  if (card > 0) {
    linhas.push({
      forma: 'CARTAO',
      valor: card,
      ...(cartaoTipo === 'DEBITO' ? { cartao: 'DEBITO' as const } : {}),
      ...(nsu ? { autorizacao: nsu } : {}),
    });
  }
  if (pixValor > 0) linhas.push({ forma: 'PIX', valor: pixValor });
  return linhas;
}
