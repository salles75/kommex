'use client';

import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/fields';
import { apiFetch } from '@/lib/api';
import { formatCurrency } from '@/lib/format';
import {
  montarPagamentos,
  resumoPagamento,
  valorInformado,
  type FormaPagamento,
  type PagamentoFechamento,
} from '@/lib/pagamento-pdv';
import { cn } from '@/lib/styles';
import { useShortcuts } from '@/lib/use-shortcuts';

const FORMAS: FormaPagamento[] = ['DINHEIRO', 'CARTAO', 'PIX'];

interface PixQrView {
  pngBase64: string;
  receiver: string;
  keyHint: string;
}

export interface ModalPagamentoPDVHandle {
  finalizar: () => void;
}

export const ModalPagamentoPDV = forwardRef<
  ModalPagamentoPDVHandle,
  {
    aberto: boolean;
    total: number;
    salvando?: boolean;
    formaInicial?: FormaPagamento;
    dinheiroInicial?: string;
    cartaoInicial?: string;
    pixInicial?: string;
    rotuloCartao?: string;
    onFechar: () => void;
    onConcluir: (pagamentos: PagamentoFechamento[]) => void;
  }
>(function ModalPagamentoPDV(
  {
    aberto,
    total,
    salvando = false,
    formaInicial = 'DINHEIRO',
    dinheiroInicial = '',
    cartaoInicial = '',
    pixInicial = '',
    rotuloCartao = '',
    onFechar,
    onConcluir,
  },
  ref,
) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const dinheiroRef = useRef<HTMLInputElement>(null);
  const cartaoRef = useRef<HTMLInputElement>(null);
  const pixRef = useRef<HTMLInputElement>(null);
  const [forma, setForma] = useState<FormaPagamento>('DINHEIRO');
  const [dinheiro, setDinheiro] = useState('');
  const [cartao, setCartao] = useState('');
  const [pix, setPix] = useState('');
  const [autorizacao, setAutorizacao] = useState('');
  const [qr, setQr] = useState<PixQrView | null>(null);
  const [qrNote, setQrNote] = useState<string | null>(null);
  const [qrLoading, setQrLoading] = useState(false);
  const formaRef = useRef(forma);
  const onConcluirRef = useRef(onConcluir);
  formaRef.current = forma;
  onConcluirRef.current = onConcluir;

  const resumo = resumoPagamento(total, valorInformado(dinheiro), valorInformado(cartao), valorInformado(pix));

  function campo(next: FormaPagamento): HTMLInputElement | null {
    if (next === 'DINHEIRO') return dinheiroRef.current;
    if (next === 'CARTAO') return cartaoRef.current;
    return pixRef.current;
  }

  function escolher(next: FormaPagamento): void {
    setForma(next);
    campo(next)?.focus();
    campo(next)?.select();
  }

  function finalizar(): void {
    const atual = resumoPagamento(total, valorInformado(dinheiro), valorInformado(cartao), valorInformado(pix));
    if (!atual.coberto || salvando) return;
    const cartaoTipo = /d[eé]bito/i.test(rotuloCartao) ? 'DEBITO' : 'CREDITO';
    onConcluirRef.current(montarPagamentos(dinheiro, cartao, pix, autorizacao, cartaoTipo));
  }

  useImperativeHandle(ref, () => ({ finalizar }));

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (aberto && !dialog.open) dialog.showModal();
    if (!aberto && dialog.open) dialog.close();
  }, [aberto]);

  useEffect(() => {
    if (!aberto) return;
    setForma(formaInicial);
    setDinheiro(dinheiroInicial);
    setCartao(cartaoInicial);
    setPix(pixInicial);
    setAutorizacao('');
    window.setTimeout(() => {
      const campoInicial =
        formaInicial === 'CARTAO' ? cartaoRef.current : formaInicial === 'PIX' ? pixRef.current : dinheiroRef.current;
      campoInicial?.focus();
      campoInicial?.select();
    }, 0);
  }, [aberto, formaInicial, dinheiroInicial, cartaoInicial, pixInicial]);

  useEffect(() => {
    if (!aberto) return;
    const amount = pix.trim();
    if (!amount || valorInformado(amount) <= 0) {
      setQr(null);
      setQrNote(null);
      setQrLoading(false);
      return;
    }
    let active = true;
    setQrLoading(true);
    const timer = window.setTimeout(() => {
      void apiFetch<PixQrView>(
        'organization/pix-qr',
        {
          method: 'POST',
          body: JSON.stringify({ amount }),
        },
        { skipInvalidate: true },
      )
        .then((data) => {
          if (!active) return;
          setQr(data);
          setQrNote(null);
        })
        .catch((error: unknown) => {
          if (!active) return;
          setQr(null);
          setQrNote(error instanceof Error && error.message ? error.message : 'Não foi possível gerar o QR.');
        })
        .finally(() => {
          if (active) setQrLoading(false);
        });
    }, 400);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [aberto, pix]);

  function mover(delta: number): void {
    const index = FORMAS.indexOf(formaRef.current);
    const next = FORMAS[(index + delta + FORMAS.length) % FORMAS.length] ?? 'DINHEIRO';
    escolher(next);
  }
  const moverRef = useRef(mover);
  useEffect(() => {
    moverRef.current = mover;
  });

  function reais(cents: number): string {
    return (cents / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function avancar(): void {
    if (salvando || resumo.excede) return;
    if (resumo.coberto) {
      finalizar();
      return;
    }
    const falta = reais(resumo.faltaCents);
    const cash = valorInformado(dinheiro);
    const card = valorInformado(cartao);
    const pixValor = valorInformado(pix);
    if (cash > 0 && card === 0 && pixValor === 0) {
      setCartao(falta);
      escolher('CARTAO');
      return;
    }
    if ((cash > 0 || card > 0) && pixValor === 0) {
      setPix(falta);
      escolher('PIX');
      return;
    }
    escolher('DINHEIRO');
  }

  function cedula(valor: string): void {
    setDinheiro(valor);
    escolher('DINHEIRO');
  }

  function valorExato(): void {
    const rest = Math.max(Math.round(total * 100) - Math.round(valorInformado(cartao) * 100) - Math.round(valorInformado(pix) * 100), 0);
    cedula(reais(rest));
  }

  useShortcuts(
    'modal',
    {
      '1': () => escolher('DINHEIRO'),
      '2': () => escolher('CARTAO'),
      '3': () => escolher('PIX'),
      Enter: avancar,
      F10: avancar,
      Esc: () => onFechar(),
      'Ctrl+1': () => cedula('10,00'),
      'Ctrl+2': () => cedula('20,00'),
      'Ctrl+5': () => cedula('50,00'),
      'Ctrl+0': () => cedula('100,00'),
      'Ctrl+e': valorExato,
    },
    aberto,
  );

  useEffect(() => {
    if (!aberto) return;
    function onArrows(event: KeyboardEvent): void {
      if (event.ctrlKey || event.altKey || event.metaKey || event.repeat) return;
      if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
        event.preventDefault();
        moverRef.current(1);
      }
      if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
        event.preventDefault();
        moverRef.current(-1);
      }
    }
    window.addEventListener('keydown', onArrows);
    return () => window.removeEventListener('keydown', onArrows);
  }, [aberto]);

  return (
    <dialog
      ref={dialogRef}
      className="m-auto max-h-[92dvh] w-[calc(100%-2rem)] max-w-xl overflow-y-auto rounded-xl border border-border bg-surface p-5 text-foreground shadow-2xl backdrop:bg-slate-950/55"
      aria-labelledby="pagamento-pdv-titulo"
      onCancel={(event) => {
        event.preventDefault();
        onFechar();
      }}
    >
      <p className="text-xs font-medium tracking-wide text-muted uppercase">Total da venda</p>
      <h2 id="pagamento-pdv-titulo" className="mt-1 text-4xl font-semibold tracking-tight tabular-nums">
        {formatCurrency(total)}
      </h2>
      <p className="mt-2 text-sm text-muted">
        1 dinheiro · 2 cartão · 3 Pix · Enter segue o restante · F10 fecha · Esc volta
      </p>
      <div className="mt-4 grid grid-cols-3 gap-2" role="tablist" aria-label="Formas de pagamento">
        {FORMAS.map((item, index) => (
          <button
            key={item}
            type="button"
            role="tab"
            aria-selected={forma === item}
            className={cn(
              'min-h-11 cursor-pointer select-none rounded-xl border px-2 text-sm font-medium',
              forma === item ? 'border-primary bg-primary text-on-primary' : 'border-border text-foreground',
            )}
            onMouseDown={(event) => {
              if (event.button !== 0) return;
              event.preventDefault();
            }}
            onClick={() => escolher(item)}
          >
            {index + 1}{' '}
            {item === 'DINHEIRO' ? 'Dinheiro' : item === 'CARTAO' ? rotuloCartao || 'Cartão' : 'Pix'}
          </button>
        ))}
      </div>
      <div className="mt-4 space-y-3">
        <Field id="pdv-cash" label="Valor recebido em dinheiro">
          <Input
            ref={dinheiroRef}
            id="pdv-cash"
            inputMode="decimal"
            value={dinheiro}
            placeholder="0,00"
            onFocus={() => setForma('DINHEIRO')}
            onChange={(event) => setDinheiro(event.target.value)}
          />
        </Field>
        <p className="text-xs text-muted">Ctrl+1 R$ 10 · Ctrl+2 R$ 20 · Ctrl+5 R$ 50 · Ctrl+0 R$ 100 · Ctrl+E valor exato</p>
        {resumo.trocoCents > 0 ? (
          <p className="rounded-xl bg-success-soft px-3 py-4 text-center text-5xl font-semibold tracking-tight text-success tabular-nums">
            Troco {formatCurrency(resumo.trocoCents / 100)}
          </p>
        ) : null}
        <Field
          id="pdv-card"
          label={rotuloCartao ? `Valor no ${rotuloCartao.toLocaleLowerCase('pt-BR')}` : 'Valor no cartão'}
          hint="Crédito e débito saem separados no cupom. A maquininha continua manual."
        >
          <Input
            ref={cartaoRef}
            id="pdv-card"
            inputMode="decimal"
            value={cartao}
            placeholder="0,00"
            onFocus={() => setForma('CARTAO')}
            onChange={(event) => setCartao(event.target.value)}
          />
        </Field>
        <Field id="pdv-card-nsu" label="Código de autorização / NSU" hint="Opcional. A maquininha continua manual.">
          <Input
            id="pdv-card-nsu"
            value={autorizacao}
            maxLength={40}
            placeholder="NSU"
            onFocus={() => setForma('CARTAO')}
            onChange={(event) => setAutorizacao(event.target.value)}
          />
        </Field>
        <Field id="pdv-pix" label="Valor no Pix">
          <Input
            ref={pixRef}
            id="pdv-pix"
            inputMode="decimal"
            value={pix}
            placeholder="0,00"
            onFocus={() => setForma('PIX')}
            onChange={(event) => setPix(event.target.value)}
          />
        </Field>
        {qr ? (
          <div className="flex flex-col items-center gap-2 rounded-2xl border bg-surface p-3">
            <img src={`data:image/png;base64,${qr.pngBase64}`} alt="QR Code PIX" className="size-44" />
            <p className="text-center text-sm text-muted">
              O QR de {formatCurrency(valorInformado(pix))} vai para o PIX de {qr.receiver} ({qr.keyHint}). O cliente
              paga no aplicativo do banco. Confirme o fechamento depois que o valor cair. O Kommex não consulta o
              extrato.
            </p>
          </div>
        ) : (
          <p className="text-sm text-muted">
            {qrLoading
              ? 'Gerando o QR...'
              : qrNote
                ? qrNote
                : 'Informe o valor no Pix para gerar o QR da chave cadastrada em Empresa. Sem a chave, o valor fica só informado no caixa.'}
          </p>
        )}
      </div>
      <p className="mt-4 text-sm text-muted">
        {resumo.excede
          ? 'Troco só sai do dinheiro. Pix e cartão não podem passar do total.'
          : resumo.faltaCents > 0
            ? `Falta ${formatCurrency(resumo.faltaCents / 100)}.`
            : resumo.coberto
              ? 'Saldo coberto.'
              : 'Informe ao menos uma forma para cobrir o total.'}
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button type="button" disabled={!resumo.coberto || salvando} onClick={finalizar}>
          {salvando ? 'Recebendo...' : 'Finalizar venda (F10)'}
        </Button>
        <Button type="button" variant="secondary" onClick={onFechar}>
          Voltar (Esc)
        </Button>
      </div>
    </dialog>
  );
});
