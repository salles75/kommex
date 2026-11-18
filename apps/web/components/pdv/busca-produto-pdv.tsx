'use client';

import { forwardRef, useEffect, useImperativeHandle, useRef, useState, useSyncExternalStore } from 'react';

import { CodeCapture } from '@/components/catalog/code-capture';
import { Field, Input } from '@/components/ui/fields';
import { formatCurrency } from '@/lib/format';
import { lerConsultaLocal, produtosVersion, subscribeProdutos } from '@/lib/pdv-catalog';
import { cn } from '@/lib/styles';
import type { ProductView } from '@/lib/types';

export interface BuscaProdutoPDVHandle {
  focus: () => void;
  clear: () => void;
  insert: (text: string) => void;
  backspace: () => void;
  confirm: () => void;
  readonly element: HTMLInputElement | null;
}

function isTypingField(node: HTMLElement): boolean {
  return node.tagName === 'INPUT' || node.tagName === 'TEXTAREA' || node.tagName === 'SELECT' || node.isContentEditable;
}

export const BuscaProdutoPDV = forwardRef<
  BuscaProdutoPDVHandle,
  {
    onProdutoSelecionado: (produto: ProductView, quantidade: string) => void;
    onDestaque?: (produto: ProductView | null) => void;
    detalhe?: (produto: ProductView) => string;
    compact?: boolean;
    onFoco?: () => void;
  }
>(function BuscaProdutoPDV({ onProdutoSelecionado, onDestaque, detalhe, compact = false, onFoco }, ref) {
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const consumed = useRef<string | null>(null);
  const onSelectRef = useRef(onProdutoSelecionado);
  const onDestaqueRef = useRef(onDestaque);
  const version = useSyncExternalStore(subscribeProdutos, produtosVersion, () => 0);

  useEffect(() => {
    onSelectRef.current = onProdutoSelecionado;
    onDestaqueRef.current = onDestaque;
  }, [onDestaque, onProdutoSelecionado]);

  useImperativeHandle(ref, () => ({
    focus() {
      inputRef.current?.focus();
      inputRef.current?.select();
    },
    clear() {
      setQuery('');
      setDebounced('');
    },
    insert(text: string) {
      setQuery((current) => `${current}${text}`);
      inputRef.current?.focus();
    },
    backspace() {
      setQuery((current) => current.slice(0, -1));
      inputRef.current?.focus();
    },
    confirm() {
      const leitura = lerConsultaLocal(inputRef.current?.value ?? '');
      const chosen =
        leitura.produtoUnico ??
        leitura.resultados.find((product) => product.id === selectedId) ??
        leitura.resultados[0];
      if (!chosen || !leitura.texto) return;
      aceitarRef.current(chosen, leitura.quantidade ?? '1');
    },
    get element() {
      return inputRef.current;
    },
  }));

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(query), 50);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (query === '') consumed.current = null;
  }, [query]);

  useEffect(() => {
    const field = inputRef.current;
    if (!field) return;
    function restore() {
      if (document.querySelector('dialog[open]')) return;
      const active = document.activeElement;
      if (active instanceof HTMLElement && isTypingField(active)) return;
      field?.focus();
    }
    function captureScan(event: KeyboardEvent) {
      if (document.querySelector('dialog[open]')) return;
      if (event.ctrlKey || event.altKey || event.metaKey || event.key.length !== 1) return;
      const active = document.activeElement;
      if (active instanceof HTMLElement && isTypingField(active)) return;
      field?.focus();
    }
    restore();
    window.addEventListener('keydown', captureScan);
    const timer = window.setInterval(restore, 700);
    return () => {
      window.removeEventListener('keydown', captureScan);
      window.clearInterval(timer);
    };
  }, []);

  function aceitar(produto: ProductView, quantidade: string): void {
    if (consumed.current === produto.id) return;
    consumed.current = produto.id;
    setQuery('');
    setDebounced('');
    setSelectedId(null);
    onDestaqueRef.current?.(null);
    onSelectRef.current(produto, quantidade);
    inputRef.current?.focus();
  }

  const aceitarRef = useRef(aceitar);
  aceitarRef.current = aceitar;

  useEffect(() => {
    const leitura = lerConsultaLocal(debounced);
    if (leitura.produtoUnico && leitura.texto) {
      aceitarRef.current(leitura.produtoUnico, leitura.quantidade ?? '1');
      return;
    }
    const destaque = leitura.texto
      ? (leitura.resultados.find((product) => product.id === selectedId) ?? leitura.resultados[0] ?? null)
      : null;
    onDestaqueRef.current?.(destaque);
  }, [debounced, selectedId, version]);

  const imediata = lerConsultaLocal(query);
  const consulta = lerConsultaLocal(debounced);
  const highlighted = selectedId ?? consulta.resultados[0]?.id ?? null;

  return (
    <div>
      <Field
        id="pdv-search"
        label="Buscar produto"
        hint={
          compact
            ? '*3 antes do código lança 3 unidades.'
            : '*3 antes do código lança 3 unidades. F1 busca. F7 deixa em espera. F8 vai para o pagamento. F10 fecha a nota. Esc limpa o carrinho.'
        }
        info={
          compact
            ? undefined
            : 'A busca lê o catálogo salvo neste caixa. Um código de barras com um único produto entra no carrinho sozinho.'
        }
      >
        <div className={cn(compact && 'flex items-center gap-2')}>
        <Input
          ref={inputRef}
          id="pdv-search"
          className={cn(compact && 'min-w-0 flex-1')}
          value={query}
          autoFocus
          placeholder="Ex.: coca 2l, arroz 5kg ou código"
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault();
              const list = consulta.resultados;
              if (!list.length) return;
              const current = Math.max(0, list.findIndex((product) => product.id === (selectedId ?? list[0]?.id)));
              const offset = event.key === 'ArrowDown' ? 1 : -1;
              const next = list[(current + offset + list.length) % list.length];
              if (next) setSelectedId(next.id);
            }
            if (event.key === 'Enter') {
              const leitura = lerConsultaLocal(event.currentTarget.value);
              const chosen =
                leitura.produtoUnico ??
                leitura.resultados.find((product) => product.id === selectedId) ??
                leitura.resultados[0];
              if (!chosen || !leitura.texto) return;
              event.preventDefault();
              aceitar(chosen, leitura.quantidade ?? '1');
            }
          }}
          onPointerDown={() => onFoco?.()}
          onFocus={() => onFoco?.()}
          onChange={(event) => setQuery(event.target.value)}
        />
        <div className={cn(!compact && 'mt-2', compact && 'shrink-0')}>
          <CodeCapture
            label={compact ? 'Câmera' : 'Ler com a câmera'}
            onCode={(code) => {
              const leitura = lerConsultaLocal(code);
              if (leitura.produtoUnico && leitura.texto) aceitar(leitura.produtoUnico, '1');
              else setQuery(code);
            }}
          />
        </div>
        </div>
      </Field>
      {imediata.quantidade && imediata.texto === '' ? (
        <p className="mt-2 text-sm text-muted">Próximo item entra com {imediata.quantidade} unidades.</p>
      ) : null}
      {consulta.texto && consulta.resultados.length === 0 ? (
        <p className="mt-2 text-sm text-muted">Nenhum produto com essas palavras.</p>
      ) : null}
      <ul className={cn('mt-2 space-y-1', compact && 'max-h-40 overflow-y-auto')}>
        {consulta.resultados.map((product) => (
          <li key={product.id}>
            <button
              type="button"
              className={cn(
                'flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm hover:bg-surface-subtle',
                product.id === highlighted && 'bg-surface-subtle',
              )}
              onMouseEnter={() => setSelectedId(product.id)}
              onClick={() => aceitar(product, imediata.quantidade ?? '1')}
            >
              <span>
                <span className="block font-medium">{product.name}</span>
                {detalhe?.(product) ? <span className="block text-xs text-muted">{detalhe(product)}</span> : null}
              </span>
              <span>{formatCurrency(product.price ?? 0)}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
});
