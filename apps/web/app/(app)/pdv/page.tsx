'use client';

import {
  IconCash,
  IconCircleCheck,
  IconHash,
  IconHelp,
  IconLock,
  IconPercentage,
  IconPrinter,
  IconSearch,
  IconTrash,
  IconUser,
  IconX,
} from '@tabler/icons-react';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent, type MouseEvent } from 'react';

import { BuscaProdutoPDV, type BuscaProdutoPDVHandle } from '@/components/pdv/busca-produto-pdv';
import { ModalPagamentoPDV, type ModalPagamentoPDVHandle } from '@/components/pdv/modal-pagamento-pdv';
import { Button } from '@/components/ui/button';
import { ConfirmModal } from '@/components/ui/confirm-modal';
import { ErrorState, InlineAlert, LoadingState } from '@/components/ui/feedback';
import { Field, Input, Select } from '@/components/ui/fields';
import { Modal } from '@/components/ui/modal';
import { PageHeader } from '@/components/ui/page';
import { useAccess, usePermission } from '@/lib/access';
import { ApiError, apiFetch } from '@/lib/api';
import { createIdempotencyKey } from '@/lib/idempotency';
import { beepErro, beepItem } from '@/lib/pdv-beep';
import { focoAposLeitura, unidadePedeQuantidade } from '@/lib/pdv-foco';
import { PDV_SHORTCUTS } from '@/lib/shortcuts';
import { useShortcuts } from '@/lib/use-shortcuts';
import { spoolReceipt, type DadosNfce } from '@/lib/silent-print';
import { formatCurrency, formatDate, formatNumber } from '@/lib/format';
import { parseLocalizedDecimal } from '@/lib/form-utils';
import { resumoPagamento, type FormaPagamento, type PagamentoFechamento } from '@/lib/pagamento-pdv';
import { indexProdutos } from '@/lib/pdv-catalog';
import {
  dropQueuedSale,
  enqueueSale,
  freshPrice,
  listHeldSales,
  listQueuedSales,
  parkSale,
  readPdvSnapshot,
  rememberPrice,
  savePdvSnapshot,
  storedPrice,
  takeHeldSale,
  type HeldSale,
} from '@/lib/pdv-counter';
import { useSincronismo } from '@/lib/use-sincronismo';
import { pendingOnOtherComputers, syncLabel, useSyncStatus } from '@/lib/sync-status';
import { loadPdv, loadSales, pdvResource, salesLoadedFromCache } from '@/lib/screen-data';
import { cn } from '@/lib/styles';
import type {
  CustomerView,
  OrderView,
  ProductView,
  PurchaseOrderView,
  StockView,
  WarehouseLocationView,
  WarehouseView,
} from '@/lib/types';
import { useResource } from '@/lib/use-resource';
import { describeFailure } from '@/lib/failure';

function rotuloFiscal(status: string | undefined): string {
  if (status === 'AUTHORIZED') return 'NFC-e autorizada';
  if (status === 'PENDING' || status === 'PARTIAL') return 'NFC-e pendente';
  if (status === 'REJECTED') return 'NFC-e recusada';
  return 'Sem NFC-e';
}

interface AtalhoPdv {
  tecla: string;
  nome: string;
  icon: typeof IconSearch;
  run: () => void;
}

const iconeAtalho: Record<string, typeof IconSearch> = {
  F1: IconHelp,
  F2: IconSearch,
  F3: IconUser,
  F4: IconPercentage,
  F5: IconTrash,
  F6: IconHash,
  F7: IconPrinter,
  F8: IconCash,
  F9: IconX,
  F10: IconCircleCheck,
  F12: IconLock,
  Esc: IconX,
};

interface CartLine {
  product: ProductView;
  quantity: string;
  unitPrice: string;
  discount: string;
  packageId: string;
}

interface ResolvedPriceView {
  unitPrice: number;
  listUnitPrice: number;
  maxDiscountPercent: number;
  limited?: boolean;
  lineProfit?: string | null;
  belowCost?: boolean;
}

export default function PdvPage(): React.ReactNode {
  const access = useAccess();
  const discountOverride = usePermission('pricing.discount.override');
  const cashAny = usePermission('cash.session.any');
  const cashSession = usePermission('cash.session');
  const cashMovement = usePermission('cash.movement');
  const cancelSale = usePermission('sales.cancel');
  const loader = useCallback(async () => {
    try {
      const fresh = await loadPdv();
      await savePdvSnapshot(fresh).catch(() => undefined);
      setOfflineCatalog(false);
      return fresh;
    } catch (error) {
      const saved = await readPdvSnapshot<Awaited<ReturnType<typeof loadPdv>>>().catch(() => null);
      if (!saved) throw error;
      setOfflineCatalog(true);
      return saved;
    }
  }, []);
  const { data, error, reload } = useResource(loader, pdvResource);
  const openSession = useMemo(() => {
    const sessions = data?.sessions ?? [];
    const own = sessions.find(
      (session) => session.status === 'OPEN' && session.openedBy === access.user?.id,
    );
    if (own) return own;
    if (!cashAny.allowed) return null;
    return sessions.find((session) => session.status === 'OPEN') ?? null;
  }, [access.user?.id, cashAny.allowed, data?.sessions]);
  const sessionWarehouseId =
    data?.registers.find((register) => register.id === openSession?.registerId)?.warehouseId ?? '';
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [buscaPreview, setBuscaPreview] = useState<ProductView | null>(null);
  const [aba, setAba] = useState<'venda' | 'historico'>('venda');
  const [pagamento, setPagamento] = useState(false);
  const [pagamentoSeed, setPagamentoSeed] = useState<{
    forma: FormaPagamento;
    dinheiro: string;
    cartao: string;
    pix: string;
    rotuloCartao: string;
  }>({ forma: 'DINHEIRO', dinheiro: '', cartao: '', pix: '', rotuloCartao: '' });
  const [launchQty, setLaunchQty] = useState('1');
  const [manualPrice, setManualPrice] = useState('');
  const [alvo, setAlvo] = useState<'codigo' | 'qtd' | 'preco'>('codigo');
  const pagamentoRef = useRef<ModalPagamentoPDVHandle>(null);
  const [cupons, setCupons] = useState<OrderView[]>([]);
  const [cuponsLocais, setCuponsLocais] = useState(false);
  const [pedidoReservado, setPedidoReservado] = useState<{ id: string; number?: string; total: number } | null>(null);
  const reservaKey = useRef<string | null>(null);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [customerEscolhido, setCustomerEscolhido] = useState<string | null>(null);
  const [warehouseEscolhido, setWarehouseEscolhido] = useState<string | null>(null);
  const memoria = useMemoriaBalcao();
  const [tecladoVisivel, alternarTeclado] = useFlag('kommex-pdv-teclado');
  const [somLigado, alternarSom] = useFlag('kommex-pdv-som');
  const [focoAutomatico, alternarFoco] = useFlag('kommex-pdv-foco');
  const [orderDiscount, setOrderDiscount] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [lastSaleId, setLastSaleId] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [painel, setPainel] = useState<null | 'help' | 'remove' | 'cancel' | 'move' | 'open' | 'close' | 'espera' | 'sync'>(null);
  const [pendente, setPendente] = useState<ProductView | null>(null);
  const [ultimo, setUltimo] = useState<ProductView | null>(null);
  const [flashId, setFlashId] = useState<string | null>(null);
  const [trocoAviso, setTrocoAviso] = useState<number | null>(null);
  const undoRef = useRef<{ id: string; quantity: string | null } | null>(null);
  const [gavetaBusy, setGavetaBusy] = useState(false);
  const [gavetaErro, setGavetaErro] = useState<string | null>(null);
  const [registerId, setRegisterId] = useState('');
  const [saving, setSaving] = useState(false);
  const [offlineCatalog, setOfflineCatalog] = useState(false);
  const [held, setHeld] = useState<HeldSale[]>([]);
  const [queuedCount, setQueuedCount] = useState(0);
  const [resolvedPrices, setResolvedPrices] = useState<Record<string, ResolvedPriceView>>({});
  const buscaRef = useRef<BuscaProdutoPDVHandle>(null);
  const sync = useSincronismo();
  const catalog = data?.products?.length ? data.products : sync.products;
  useEffect(() => {
    if (catalog.length) indexProdutos(catalog);
  }, [catalog]);

  const customerId =
    customerEscolhido ??
    (data?.customers.some((item) => item.id === memoria.customerId) ? memoria.customerId : '');
  const warehouse =
    sessionWarehouseId ||
    warehouseEscolhido ||
    (data?.warehouses.some((item) => item.id === memoria.warehouseId) ? memoria.warehouseId : '') ||
    data?.warehouses[0]?.id ||
    '';
  const supplierByProduct = useMemo(() => lastSuppliers(data?.purchases ?? []), [data?.purchases]);
  const preview =
    buscaPreview ??
    cart.find((line) => line.product.id === selectedId)?.product ??
    cart.at(-1)?.product ??
    null;
  useEffect(() => {
    if (!data) return;
    let canceled = false;
    const timer = window.setTimeout(async () => {
      const prices: Record<string, ResolvedPriceView> = {};
      await Promise.all(
        cart.map(async (line) => {
          const quantity = parseLocalizedDecimal(line.quantity);
          if (quantity == null || quantity <= 0) return;
          const params = new URLSearchParams({
            productId: line.product.id,
            quantity: String(quantity),
          });
          if (customerId) params.set('customerId', customerId);
          if (line.packageId) params.set('packageId', line.packageId);
          const itemDiscount = percent(line.discount);
          const totalDiscount = percent(orderDiscount);
          const typedPrice = parseLocalizedDecimal(line.unitPrice);
          if (typedPrice != null) params.set('unitPrice', String(typedPrice));
          if (itemDiscount > 0) params.set('itemDiscountPercent', String(itemDiscount));
          if (totalDiscount > 0) params.set('orderDiscountPercent', String(totalDiscount));
          const key = params.toString();
          const cached = freshPrice<ResolvedPriceView>(key);
          if (cached) {
            prices[line.product.id] = cached;
            return;
          }
          try {
            const resolved = await apiFetch<ResolvedPriceView>(`pricing/resolve?${key}`);
            prices[line.product.id] = resolved;
            rememberPrice(key, resolved);
          } catch {
            const stored = await storedPrice<ResolvedPriceView>(key);
            if (stored) prices[line.product.id] = stored;
          }
        }),
      );
      if (!canceled) setResolvedPrices(prices);
    }, 120);
    return () => {
      canceled = true;
      window.clearTimeout(timer);
    };
  }, [cart, customerId, data, orderDiscount]);
  const pricedCart = cart.map((line) => {
    const resolved = resolvedPrices[line.product.id];
    const quote = {
      listPrice: resolved?.listUnitPrice ?? line.product.price ?? 0,
      cap: resolved?.maxDiscountPercent ?? line.product.maxDiscountPercent ?? 0,
    };
    const unit = resolved?.unitPrice ?? quote.listPrice;
    return {
      ...line,
      quote,
      unit,
      lineTotal: unit * (parseLocalizedDecimal(line.quantity) ?? 0),
    };
  });
  const subtotal = pricedCart.reduce(
    (sum, line) => sum + line.quote.listPrice * (parseLocalizedDecimal(line.quantity) ?? 0),
    0,
  );
  const total = pricedCart.reduce((sum, line) => sum + line.lineTotal, 0);
  const warehouseRow = data?.warehouses.find((item) => item.id === warehouse);
  const branch = data?.branches.find((item) => item.id === warehouseRow?.branchId);
  const selectedCustomer = data?.customers.find((item) => item.id === customerId);
  const issuerState = (warehouseRow?.state || branch?.state || '').trim().toUpperCase();
  const customerState = (selectedCustomer?.state || '').trim().toUpperCase();
  const interstate = Boolean(customerState && issuerState && customerState !== issuerState);
  const nfceLimit = Number(branch?.nfceMaxAmount ?? 10000);
  const overNfceLimit = Number.isFinite(nfceLimit) && total > nfceLimit;

  function avisarLeitura(product: ProductView): void {
    const notice = data ? stockNotice(product, warehouse, data.stock) : null;
    if (notice?.startsWith('Sem estoque')) {
      beepErro();
      setFailure(notice);
      return;
    }
    beepItem();
    setFailure(null);
  }

  function campoDoOperador(node: Element | null): boolean {
    if (!(node instanceof HTMLElement)) return false;
    return node.tagName === 'INPUT' || node.tagName === 'SELECT' || node.tagName === 'TEXTAREA' || node.isContentEditable;
  }

  function focarBusca(motivo: 'atalho' | 'lancamento' | 'fluxo' | 'acao' = 'acao'): void {
    if (motivo === 'lancamento') {
      buscaRef.current?.clear();
      buscaRef.current?.focus();
      return;
    }
    if (motivo !== 'atalho' && !focoAutomatico) return;
    const aplicar = () => {
      if (document.querySelector('dialog[open]')) return;
      if (motivo === 'acao' && campoDoOperador(document.activeElement)) return;
      buscaRef.current?.focus();
    };
    if (motivo === 'atalho' && !document.querySelector('dialog[open]')) {
      buscaRef.current?.focus();
      return;
    }
    window.setTimeout(aplicar, 0);
  }

  function focarCampoDireto(id: string): void {
    window.setTimeout(() => {
      const field = document.getElementById(id);
      if (field instanceof HTMLInputElement) {
        field.focus();
        field.select();
      } else if (field instanceof HTMLElement) field.focus();
    }, 0);
  }

  function confirmarLeitura(product: ProductView, quantity = '1'): void {
    const destino = focoAposLeitura(product, quantity !== '1');
    setTrocoAviso(null);
    avisarLeitura(product);
    if (destino === 'busca') {
      addProduct(product, quantity);
      return;
    }
    setPendente(product);
    setBuscaPreview(product);
    setSelectedId(null);
    setManualPrice('');
    setLaunchQty('');
    setAlvo(destino === 'preco' ? 'preco' : 'qtd');
    buscaRef.current?.clear();
    focarCampoDireto(destino === 'preco' ? 'pdv-price' : 'pdv-qty');
  }

  function lancarDoPainel(): void {
    const product = pendente;
    if (!product) {
      focarBusca('lancamento');
      return;
    }
    const precoDigitado = parseLocalizedDecimal(manualPrice);
    if ((product.price == null || product.price <= 0) && (precoDigitado == null || precoDigitado <= 0)) {
      beepErro();
      setFailure('Informe o preço antes de lançar.');
      setAlvo('preco');
      focarCampoDireto('pdv-price');
      return;
    }
    if (unidadePedeQuantidade(product.unit) && !launchQty.trim()) {
      setAlvo('qtd');
      focarCampoDireto('pdv-qty');
      return;
    }
    addProduct(product, launchQty.trim() || '1');
  }

  function addProduct(product: ProductView, quantity = '1') {
    const fromSearch = parseLocalizedDecimal(quantity) ?? 1;
    const typed = parseLocalizedDecimal(launchQty) ?? 1;
    const adding = quantity !== '1' ? fromSearch : typed > 0 ? typed : 1;
    if (adding <= 0) return;
    const price = manualPrice;
    const found = cart.find((line) => line.product.id === product.id);
    undoRef.current = { id: product.id, quantity: found ? found.quantity : null };
    setCart((current) => {
      const existing = current.find((line) => line.product.id === product.id);
      if (existing) {
        const next = (parseLocalizedDecimal(existing.quantity) ?? 0) + adding;
        return current.map((line) =>
          line.product.id === product.id ? { ...line, quantity: String(next) } : line,
        );
      }
      return [
        ...current,
        { product, quantity: String(adding), unitPrice: price, discount: '', packageId: '' },
      ];
    });
    setPendente(null);
    setUltimo(product);
    setFlashId(product.id);
    setSelectedId(product.id);
    setLaunchQty('1');
    setManualPrice('');
    setAlvo('codigo');
    focarBusca('lancamento');
  }

  function desfazerUltimo(): void {
    const undo = undoRef.current;
    if (!undo) {
      setFailure('Não há lançamento para desfazer.');
      return;
    }
    undoRef.current = null;
    setCart((current) => {
      if (undo.quantity == null) return current.filter((line) => line.product.id !== undo.id);
      return current.map((line) => (line.product.id === undo.id ? { ...line, quantity: undo.quantity ?? line.quantity } : line));
    });
    setSelectedId(undo.quantity == null ? null : undo.id);
    setPendente(null);
    setMessage('Último lançamento desfeito.');
    focarBusca('acao');
  }

  function moverGrade(delta: number): void {
    if (!cart.length) return;
    const index = cart.findIndex((line) => line.product.id === selectedId);
    const next = index < 0 ? (delta < 0 ? cart.length - 1 : 0) : (index + delta + cart.length) % cart.length;
    const line = cart[next];
    if (!line) return;
    setSelectedId(line.product.id);
    setBuscaPreview(null);
    setPendente(null);
    document.getElementById(`pdv-linha-${line.product.id}`)?.focus();
  }

  async function printQuote() {
    if (!cart.length) return;
    setSaving(true);
    setFailure(null);
    try {
      const document = await apiFetch('printing/quotes', {
        method: 'POST',
        body: JSON.stringify({
          customerId: customerId || undefined,
          ...(percent(orderDiscount) > 0
            ? { discountPercent: roundPercent(percent(orderDiscount)) }
            : {}),
          items: pricedCart.map((line) => saleLine(line, discountOverride.allowed)),
        }),
      });
      sessionStorage.setItem('kommex-quote-print', JSON.stringify(document));
      window.open('/imprimir/orcamento', '_blank', 'noopener');
    } catch (quoteError) {
      setFailure(
        describeFailure(quoteError, 'Não foi possível montar o orçamento.',)
      );
    } finally {
      setSaving(false);
    }
  }

  async function emitirNota() {
    if (saving || (!cart.length && !pedidoReservado)) return;
    if (!warehouse) return;
    setSaving(true);
    setFailure(null);
    setMessage(null);
    if (pedidoReservado) {
      const printed = await spoolReceipt(pedidoReservado.id);
      if (!printed.printed) {
        window.open(`/imprimir/venda/${pedidoReservado.id}?kind=RECEIPT`, '_blank', 'noopener');
      }
      setMessage(
        `Nota ${pedidoReservado.number ?? pedidoReservado.id} já está reservada. O cliente leva o cupom ao caixa.`,
      );
      setSaving(false);
      return;
    }
    if (!reservaKey.current) reservaKey.current = createIdempotencyKey();
    const idempotencyKey = reservaKey.current;
    const body = {
      warehouseId: warehouse,
      customerId: customerId || undefined,
      channel: 'COUNTER' as const,
      paymentMode: 'CASH' as const,
      idempotencyKey,
      ...(percent(orderDiscount) > 0 ? { discountPercent: roundPercent(percent(orderDiscount)) } : {}),
      items: pricedCart.map((line) => saleLine(line, discountOverride.allowed)),
    };
    try {
      const created = await apiFetch<{ id: string; number?: string }>('sales/orders', {
        method: 'POST',
        body: JSON.stringify(body),
      });
      setLastSaleId(created.id);
      limparBalcao();
      const printed = await spoolReceipt(created.id);
      if (!printed.printed) {
        window.open(`/imprimir/venda/${created.id}?kind=RECEIPT`, '_blank', 'noopener');
      }
      setMessage(
        `Nota ${created.number ?? ''} emitida. O cliente leva o cupom ao caixa. O estoque deste depósito ficou reservado até o recebimento.`,
      );
    } catch (error) {
      if (error instanceof ApiError) {
        reservaKey.current = null;
        setFailure(describeFailure(error, 'Não foi possível concluir a operação.'));
      } else {
        await enqueueSale({
          id: idempotencyKey,
          idempotencyKey,
          body,
          createdAt: new Date().toISOString(),
        });
        reservaKey.current = null;
        limparBalcao();
        setQueuedCount((await listQueuedSales().catch(() => [])).length);
        setMessage('Sem rede. A nota ficou neste caixa e será enviada quando a nuvem voltar.');
      }
    } finally {
      setSaving(false);
      focarBusca('fluxo');
    }
  }

  function abrirPagamento() {
    if (!cart.length && !pedidoReservado) return;
    if (interstate || overNfceLimit) return;
    setAba('venda');
    setPagamento(true);
    window.setTimeout(() => document.getElementById('pdv-cash')?.focus(), 0);
  }

  function limparBalcao() {
    setCart([]);
    setSelectedId(null);
    setBuscaPreview(null);
    setPendente(null);
    setOrderDiscount('');
    setCustomerEscolhido(null);
    setWarehouseEscolhido(null);
    setPagamento(false);
    setPedidoReservado(null);
    setLaunchQty('1');
    setManualPrice('');
    setAlvo('codigo');
    reservaKey.current = null;
    buscaRef.current?.clear();
  }

  function valorDaVenda(): number {
    return pedidoReservado?.total ?? total;
  }

  function abrirRecebimento(
    forma: FormaPagamento,
    valores: { dinheiro?: string; cartao?: string; pix?: string; rotuloCartao?: string } = {},
  ) {
    setPagamentoSeed({
      forma,
      dinheiro: valores.dinheiro ?? '',
      cartao: valores.cartao ?? '',
      pix: valores.pix ?? '',
      rotuloCartao: valores.rotuloCartao ?? '',
    });
    abrirPagamento();
  }

  function definirQuantidade(value: string) {
    if (!selectedId) {
      setLaunchQty(value);
      return;
    }
    setCart((current) =>
      current.map((item) => (item.product.id === selectedId ? { ...item, quantity: value } : item)),
    );
  }

  function definirPreco(value: string) {
    if (!selectedId) {
      setManualPrice(value);
      return;
    }
    setCart((current) =>
      current.map((item) => (item.product.id === selectedId ? { ...item, unitPrice: value } : item)),
    );
  }

  function ajustarQuantidade(delta: number) {
    const atual = selectedId
      ? (cart.find((line) => line.product.id === selectedId)?.quantity ?? '1')
      : launchQty;
    const base = parseLocalizedDecimal(atual) ?? 1;
    const next = Math.max(1, base + delta);
    definirQuantidade(String(next));
  }

  function destinoDoTeclado(): 'codigo' | 'qtd' | 'preco' {
    const active = document.activeElement;
    if (active instanceof HTMLElement) {
      if (active.id === 'pdv-price') return 'preco';
      if (active.id === 'pdv-qty') return 'qtd';
      if (active.id === 'pdv-search') return 'codigo';
    }
    return alvo;
  }

  function digitar(char: string) {
    const active = document.activeElement;
    const emOutroCampo =
      active instanceof HTMLElement &&
      active.id !== 'pdv-search' &&
      active.id !== 'pdv-qty' &&
      active.id !== 'pdv-price' &&
      (active.tagName === 'INPUT' || active.tagName === 'SELECT' || active.tagName === 'TEXTAREA' || active.isContentEditable);
    if (emOutroCampo && char !== 'OK') return;
    const destino = destinoDoTeclado();
    if (destino === 'codigo') {
      if (char === '⌫') buscaRef.current?.backspace();
      else if (char === 'C') buscaRef.current?.clear();
      else if (char === 'OK') buscaRef.current?.confirm();
      else buscaRef.current?.insert(char);
      return;
    }
    const atual =
      destino === 'qtd'
        ? selectedId
          ? (cart.find((line) => line.product.id === selectedId)?.quantity ?? '')
          : launchQty
        : selectedId
          ? (cart.find((line) => line.product.id === selectedId)?.unitPrice ?? '')
          : manualPrice;
    if (char === 'OK') {
      if (pendente) lancarDoPainel();
      else if (destino === 'qtd' && buscaPreview) confirmarLeitura(buscaPreview);
      return;
    }
    const proximo =
      char === '⌫'
        ? atual.slice(0, -1)
        : char === 'C'
          ? ''
          : char === ',' && atual.includes(',')
            ? atual
            : `${atual}${char}`;
    if (destino === 'qtd') definirQuantidade(proximo);
    else definirPreco(proximo);
  }

  const quantidadePainel = selectedId
    ? (cart.find((line) => line.product.id === selectedId)?.quantity ?? launchQty)
    : launchQty;
  const precoPainel = selectedId
    ? (cart.find((line) => line.product.id === selectedId)?.unitPrice ?? manualPrice)
    : manualPrice;

  async function emitirNfce(orderId: string, number?: string): Promise<void> {
    const document = await apiFetch<{
      id: string;
      status?: string;
      series?: string | null;
      number?: number | null;
      accessKey?: string | null;
      providerProtocol?: string | null;
      payload?: { contingency?: boolean } | null;
    }>('fiscal/documents', {
      method: 'POST',
      body: JSON.stringify({
        salesOrderId: orderId,
        kind: 'NFCE',
        idempotencyKey: createIdempotencyKey(),
      }),
    });
    const dados: DadosNfce = {
      accessKey: document.accessKey,
      series: document.series,
      number: document.number,
      protocol: document.providerProtocol,
      contingency: document.payload?.contingency === true,
      authorized: document.status === 'AUTHORIZED',
    };
    const printed = await spoolReceipt(orderId, dados);
    if (!printed.printed) window.open(`/imprimir/fiscal/${document.id}`, '_blank', 'noopener');
    const contingency = document.payload?.contingency === true && document.status !== 'AUTHORIZED';
    setCupons((current) =>
      current.map((cupom) =>
        cupom.id === orderId
          ? { ...cupom, fiscalStatus: document.status === 'AUTHORIZED' ? 'AUTHORIZED' : 'PENDING' }
          : cupom,
      ),
    );
    setMessage(
      contingency
        ? `Venda ${number ?? ''} recebida. A SEFAZ não respondeu: a NFC-e saiu em contingência${printed.where ? ` para ${printed.where}` : ''}. Transmita em até 24 horas.`
        : printed.printed
          ? `Venda ${number ?? ''} recebida. A NFC-e foi para ${printed.where}.`
          : `Venda ${number ?? ''} recebida. A NFC-e abriu na tela porque não há impressora de cupom vinculada.`,
    );
  }

  async function fecharVenda(pagamentos: PagamentoFechamento[]) {
    if (saving) return;
    if (!cart.length && !pedidoReservado) {
      if (lastSaleId) {
        const printed = await spoolReceipt(lastSaleId);
        if (!printed.printed) window.open(`/imprimir/venda/${lastSaleId}?kind=RECEIPT`, '_blank', 'noopener');
      }
      return;
    }
    if (interstate) {
      setFailure('NFC-e é só interna. Cliente de outro estado emite NF-e em Vendas.');
      return;
    }
    if (overNfceLimit) {
      setFailure(`O valor passa do limite da NFC-e (${formatCurrency(nfceLimit)}). Emita NF-e em Vendas.`);
      return;
    }
    if (!openSession) {
      setAba('venda');
      setPagamento(true);
      setFailure('Abra o turno no Caixa antes de receber. A baixa e a NFC-e precisam do caixa aberto.');
      return;
    }
    if (!warehouse) return;
    const dinheiro = pagamentos.filter((item) => item.forma === 'DINHEIRO').reduce((sum, item) => sum + item.valor, 0);
    const cartao = pagamentos.filter((item) => item.forma === 'CARTAO').reduce((sum, item) => sum + item.valor, 0);
    const pix = pagamentos.filter((item) => item.forma === 'PIX').reduce((sum, item) => sum + item.valor, 0);
    const resumo = resumoPagamento(pedidoReservado?.total ?? total, dinheiro, cartao, pix);
    if (!resumo.coberto) {
      setAba('venda');
      setPagamento(true);
      setFailure(
        resumo.excede
          ? 'Troco só sai do dinheiro. Pix e cartão não podem passar do total.'
          : `Falta ${formatCurrency(resumo.faltaCents / 100)} para quitar a venda.`,
      );
      return;
    }
    setSaving(true);
    setFailure(null);
    setMessage(null);
    setAba('venda');
    if (!reservaKey.current) reservaKey.current = createIdempotencyKey();
    const idempotencyKey = reservaKey.current;
    const body = {
      warehouseId: warehouse,
      customerId: customerId || undefined,
      channel: 'COUNTER' as const,
      paymentMode: 'CASH' as const,
      idempotencyKey,
      ...(percent(orderDiscount) > 0 ? { discountPercent: roundPercent(percent(orderDiscount)) } : {}),
      items: pricedCart.map((line) => saleLine(line, discountOverride.allowed)),
    };
    let reserved = pedidoReservado;
    try {
      if (!reserved) {
        const created = await apiFetch<{ id: string; number?: string; total?: number }>('sales/orders', {
          method: 'POST',
          body: JSON.stringify(body),
        });
        reserved = {
          id: created.id,
          number: created.number,
          total: typeof created.total === 'number' ? created.total : total,
        };
        setPedidoReservado(reserved);
      }
    } catch (error) {
      if (error instanceof ApiError) {
        reservaKey.current = null;
        setFailure(describeFailure(error, 'Não foi possível concluir a operação.'));
        setSaving(false);
        return;
      }
      await enqueueSale({
        id: idempotencyKey,
        idempotencyKey,
        body,
        createdAt: new Date().toISOString(),
      });
      reservaKey.current = null;
      limparBalcao();
      setQueuedCount((await listQueuedSales().catch(() => [])).length);
      setMessage(
        'Sem rede. A pré-venda ficou neste caixa. Estoque, caixa e NFC-e acontecem no recebimento. A nuvem recebe a fila quando a conexão voltar.',
      );
      setSaving(false);
      focarBusca('fluxo');
      return;
    }
    const tenders = pagamentos.map((item) => ({
      method:
        item.forma === 'DINHEIRO'
          ? ('CASH' as const)
          : item.forma === 'PIX'
            ? ('PIX' as const)
            : item.cartao === 'DEBITO'
              ? ('DEBIT' as const)
              : ('CARD' as const),
      amount: item.valor,
      ...(item.autorizacao ? { authorizationCode: item.autorizacao } : {}),
    }));
    try {
      await apiFetch(`sales/orders/${reserved.id}/confirm`, {
        method: 'POST',
        body: JSON.stringify({ sessionId: openSession.id, tenders }),
      });
    } catch (error) {
      setFailure(describeFailure(error, 'Não foi possível receber esta venda.'));
      setSaving(false);
      return;
    }
    const cupom: OrderView = {
      id: reserved.id,
      number: reserved.number ?? reserved.id,
      customerId: customerId || null,
      customerName: selectedCustomer?.name ?? null,
      warehouseId: warehouse,
      warehouseName: warehouseRow?.name ?? null,
      priceListId: null,
      priceListName: null,
      status: 'CONFIRMED',
      channel: 'COUNTER',
      fiscalStatus: 'PENDING',
      reserved: false,
      total: reserved.total,
      createdAt: new Date().toISOString(),
      canceledAt: null,
      items: pricedCart.map((line) => ({
        productId: line.product.id,
        productName: line.product.name,
        quantity: parseLocalizedDecimal(line.quantity) ?? 0,
        unitPrice: line.unit,
        lineTotal: line.lineTotal,
      })),
    };
    setCupons((current) => [cupom, ...current.filter((item) => item.id !== cupom.id)]);
    setLastSaleId(reserved.id);
    const troco = resumoPagamento(
      reserved.total,
      pagamentos.filter((item) => item.forma === 'DINHEIRO').reduce((sum, item) => sum + item.valor, 0),
      pagamentos.filter((item) => item.forma === 'CARTAO').reduce((sum, item) => sum + item.valor, 0),
      pagamentos.filter((item) => item.forma === 'PIX').reduce((sum, item) => sum + item.valor, 0),
    );
    setTrocoAviso(troco.trocoCents > 0 ? troco.trocoCents / 100 : null);
    limparBalcao();
    try {
      await emitirNfce(reserved.id, reserved.number);
    } catch (error) {
      const reason = describeFailure(error, 'não foi possível emitir a NFC-e');
      setMessage(`Venda ${reserved.number ?? ''} está paga, com estoque e financeiro baixados. A NFC-e ficou pendente: ${reason}`);
    } finally {
      setSaving(false);
      focarBusca('fluxo');
    }
  }

  async function refreshCounter() {
    const [parked, queued] = await Promise.all([
      listHeldSales().catch(() => []),
      listQueuedSales().catch(() => []),
    ]);
    setHeld(parked);
    setQueuedCount(queued.length);
  }

  async function holdSale() {
    if (pedidoReservado) {
      setFailure('Esta venda já está reservada. F10 conclui o recebimento.');
      return;
    }
    if (cart.length === 0) {
      if (held.length === 0) return;
      setPainel('espera');
      return;
    }
    const label = pricedCart.map((line) => line.product.name).slice(0, 2).join(', ');
    await parkSale({
      id: createIdempotencyKey(),
      at: new Date().toISOString(),
      label: label || 'Venda em espera',
      cart,
      customerId,
      warehouseId: warehouse,
      orderDiscount,
    });
    setCart([]);
    setSelectedId(null);
    setBuscaPreview(null);
    buscaRef.current?.clear();
    setOrderDiscount('');
    setPagamento(false);
    await refreshCounter();
    setMessage('Venda em espera. Alt+E abre a lista e o número retoma a venda.');
    focarBusca('fluxo');
  }

  async function restoreSale(id: string) {
    if (cart.length > 0) {
      setFailure('Deixe a venda atual em espera antes de recuperar outra.');
      return;
    }
    const sale = await takeHeldSale(id);
    if (!sale) return;
    setCart(sale.cart as CartLine[]);
    setCustomerEscolhido(sale.customerId);
    if (!sessionWarehouseId) setWarehouseEscolhido(sale.warehouseId);
    gravarMemoriaBalcao({ customerId: sale.customerId, warehouseId: sale.warehouseId });
    setOrderDiscount(sale.orderDiscount);
    await refreshCounter();
    setMessage('Venda recuperada.');
    focarBusca('fluxo');
  }

  useEffect(() => {
    let stopped = false;
    void loadSales()
      .then((orders) => {
        if (stopped) return;
        setCupons(orders.filter((order) => (order.channel ?? 'ORDER') === 'COUNTER'));
        setCuponsLocais(salesLoadedFromCache());
      })
      .catch(() => undefined);
    return () => {
      stopped = true;
    };
  }, []);

  useEffect(() => {
    void refreshCounter();
    let stopped = false;
    async function flush() {
      let sent = false;
      const rows = await listQueuedSales().catch(() => []);
      for (const row of rows) {
        if (stopped) return;
        try {
          const created = await apiFetch<{ id: string; number?: string }>('sales/orders', {
            method: 'POST',
            body: JSON.stringify(row.body),
          });
          await dropQueuedSale(row.id);
          sent = true;
          setLastSaleId(created.id);
          setMessage(
            `Pré-venda ${created.number ?? ''} reservada. O estoque ainda não foi baixado.`,
          );
        } catch (error) {
          if (stopped) return;
          if (error instanceof ApiError) {
            setFailure(describeFailure(error, 'Não foi possível enviar a venda guardada neste caixa.'));
          }
          return;
        }
      }
      if (!stopped && sent) await refreshCounter();
    }
    void flush();
    window.addEventListener('online', flush);
    const timer = window.setInterval(() => void flush(), 20000);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      window.removeEventListener('online', flush);
    };
  }, []);

  function focarCampo(id: string): void {
    setAba('venda');
    window.setTimeout(() => {
      const field = document.getElementById(id);
      if (!(field instanceof HTMLElement)) return;
      field.focus();
      if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) field.select();
    }, 0);
  }

  function focarLinha(rotulo: string, fallback: string): void {
    const line = cart.find((item) => item.product.id === selectedId);
    if (line) {
      const esperado = `${rotulo} de ${line.product.name}`;
      const field = [...document.querySelectorAll('input')].find((input) => input.getAttribute('aria-label') === esperado);
      if (field instanceof HTMLInputElement) {
        field.focus();
        field.select();
        return;
      }
    }
    focarCampo(fallback);
  }

  function pedirRemocao(): void {
    const line = cart.find((item) => item.product.id === selectedId) ?? cart.at(-1);
    if (!line) {
      setFailure('Não há item para tirar.');
      return;
    }
    setSelectedId(line.product.id);
    setFailure(null);
    setPainel('remove');
  }

  function pedirCancelamento(): void {
    if (!cart.length && !pedidoReservado) {
      setFailure('Não há venda para cancelar.');
      return;
    }
    if (pedidoReservado && !cancelSale.ready) return;
    if (pedidoReservado && !cancelSale.allowed) {
      setFailure('Esta venda já está reservada. Só quem pode cancelar vendas encerra esse pedido.');
      return;
    }
    setFailure(null);
    setPainel('cancel');
  }

  function confirmarRemocao(): void {
    const line = cart.find((item) => item.product.id === selectedId) ?? cart.at(-1);
    setPainel(null);
    if (!line) return;
    setCart((current) => current.filter((item) => item.product.id !== line.product.id));
    setSelectedId(null);
    focarBusca('fluxo');
  }

  async function confirmarCancelamento(): Promise<void> {
    if (saving) return;
    setPainel(null);
    if (pedidoReservado) {
      setSaving(true);
      try {
        await apiFetch(`sales/orders/${pedidoReservado.id}/cancel`, { method: 'POST' });
      } catch (error) {
        setFailure(describeFailure(error, 'Não foi possível cancelar a venda.'));
        setSaving(false);
        return;
      }
      setSaving(false);
    }
    limparBalcao();
    focarBusca('fluxo');
  }

  function reimprimir(): void {
    if (!lastSaleId) {
      setFailure('Não há cupom para reimprimir.');
      return;
    }
    void spoolReceipt(lastSaleId).then((printed) => {
      if (!printed.printed) window.open(`/imprimir/venda/${lastSaleId}?kind=RECEIPT`, '_blank', 'noopener');
    });
  }

  function abrirGaveta(): void {
    if (!cashMovement.ready) return;
    if (!cashMovement.allowed) {
      setFailure('Sem permissão para sangria ou suprimento.');
      return;
    }
    if (!openSession) {
      setFailure('Abra o caixa antes de registrar sangria ou suprimento.');
      return;
    }
    setGavetaErro(null);
    setPainel('move');
  }

  function abrirCaixaTecla(): void {
    if (!cashSession.ready) return;
    if (!cashSession.allowed) {
      setFailure('Sem permissão para abrir ou fechar o caixa.');
      return;
    }
    setGavetaErro(null);
    if (openSession) {
      setPainel('close');
      return;
    }
    setRegisterId((current) => current || data?.registers[0]?.id || '');
    setPainel('open');
  }

  function fecharPainel(): void {
    setPainel(null);
    setGavetaErro(null);
    focarBusca('acao');
  }

  function acaoAtalho(key: string): void {
    if (key === 'F1') {
      setAba('venda');
      setPainel('help');
      return;
    }
    if (key === 'F2') {
      setAba('venda');
      setAlvo('codigo');
      focarBusca('atalho');
      return;
    }
    if (key === 'F3') {
      focarCampo('pdv-customer');
      return;
    }
    if (key === 'F4') {
      focarLinha('Desconto', 'pdv-order-discount');
      return;
    }
    if (key === 'F5') {
      pedirRemocao();
      return;
    }
    if (key === 'F6') {
      focarLinha('Quantidade', 'pdv-qty');
      return;
    }
    if (key === 'F7') {
      reimprimir();
      return;
    }
    if (key === 'F8') {
      abrirGaveta();
      return;
    }
    if (key === 'F9') {
      pedirCancelamento();
      return;
    }
    if (key === 'F10') {
      if (pagamento) pagamentoRef.current?.finalizar();
      else abrirPagamento();
      return;
    }
    if (key === 'F12') {
      abrirCaixaTecla();
      return;
    }
    if (key === 'Alt+1') {
      abrirRecebimento('DINHEIRO');
      return;
    }
    if (key === 'Alt+2') {
      abrirRecebimento('DINHEIRO', { dinheiro: moneyInput(valorDaVenda()) });
      return;
    }
    if (key === 'Alt+3') {
      abrirRecebimento('PIX', { pix: moneyInput(valorDaVenda()) });
      return;
    }
    if (key === 'Alt+4') {
      abrirRecebimento('CARTAO', { cartao: moneyInput(valorDaVenda()), rotuloCartao: 'Cartão de crédito' });
      return;
    }
    if (key === 'Alt+5') {
      abrirRecebimento('CARTAO', { cartao: moneyInput(valorDaVenda()), rotuloCartao: 'Cartão de débito' });
      return;
    }
    if (key === 'Alt+e') {
      void holdSale();
      return;
    }
    if (key === 'Alt+n') {
      void emitirNota();
      return;
    }
    if (key === 'Alt+c') {
      focarCampo('pdv-customer');
      return;
    }
    if (key === 'Alt+d') {
      focarCampo('pdv-warehouse');
      return;
    }
    if (key === 'Ctrl+r') {
      if (ultimo) confirmarLeitura(ultimo);
      else setFailure('Não há item para repetir.');
      return;
    }
    if (key === 'Ctrl+z') {
      desfazerUltimo();
      return;
    }
    if (key === 'Alt+p') {
      setAba('venda');
      setPainel('sync');
      return;
    }
    if (key === 'Alt+m') {
      alternarSom();
      return;
    }
    if (key === 'Alt+k') {
      alternarTeclado();
      return;
    }
    if (key === 'ArrowUp') {
      moverGrade(-1);
      return;
    }
    if (key === 'ArrowDown') {
      moverGrade(1);
      return;
    }
    if (key === '+' || key === '-') {
      if (selectedId) ajustarQuantidade(key === '+' ? 1 : -1);
      return;
    }
    if (key === 'Delete') {
      pedirRemocao();
      return;
    }
    if (key === 'd' || key === 'D') {
      focarLinha('Desconto', 'pdv-order-discount');
      return;
    }
    if (key === 'Enter') {
      const active = document.activeElement;
      if (!(active instanceof HTMLElement) || active.id === 'pdv-search') return;
      if (active.id === 'pdv-qty' || active.id === 'pdv-price') {
        lancarDoPainel();
        return;
      }
      if (active.id.startsWith('pdv-linha-')) {
        active.querySelector('input')?.focus();
        return;
      }
      const label = active.getAttribute('aria-label') ?? '';
      if (label.startsWith('Quantidade de') || label.startsWith('Desconto de')) {
        active.closest('tr')?.focus();
      }
      return;
    }
    const active = document.activeElement;
    const field = buscaRef.current?.element ?? null;
    if (!(active instanceof HTMLElement) || active === field) return;
    const label = active.getAttribute('aria-label') ?? '';
    if (label.startsWith('Quantidade de') || label.startsWith('Desconto de')) {
      active.closest('tr')?.focus();
      return;
    }
    focarBusca('atalho');
  }

  async function registrarMovimento(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!openSession) return;
    const form = new FormData(event.currentTarget);
    const kind = String(form.get('kind')) === 'SUPPLY' ? 'SUPPLY' : 'WITHDRAWAL';
    const amount = parseLocalizedDecimal(String(form.get('amount') ?? ''));
    if (amount == null || amount <= 0) {
      setGavetaErro('Informe um valor maior que zero.');
      return;
    }
    setGavetaBusy(true);
    setGavetaErro(null);
    try {
      await apiFetch(`cash/sessions/${openSession.id}/movements`, {
        method: 'POST',
        body: JSON.stringify({ kind, amount, reason: String(form.get('reason') ?? '') }),
      });
      setPainel(null);
      setMessage(kind === 'WITHDRAWAL' ? 'Sangria registrada.' : 'Suprimento registrado.');
      await reload();
      focarBusca('fluxo');
    } catch (error) {
      setGavetaErro(describeFailure(error, 'Não foi possível registrar o movimento.'));
    } finally {
      setGavetaBusy(false);
    }
  }

  async function abrirTurno(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!registerId) return;
    const parsed = parseLocalizedDecimal(String(new FormData(event.currentTarget).get('openingAmount') ?? ''));
    const openingAmount = parsed != null && parsed >= 0 ? parsed : 0;
    setGavetaBusy(true);
    setGavetaErro(null);
    try {
      await apiFetch('cash/sessions', {
        method: 'POST',
        body: JSON.stringify({
          registerId,
          openingAmount,
          idempotencyKey: createIdempotencyKey(),
        }),
      });
      setPainel(null);
      setMessage('Caixa aberto.');
      await reload();
      focarBusca('fluxo');
    } catch (error) {
      setGavetaErro(describeFailure(error, 'Não foi possível abrir o caixa.'));
    } finally {
      setGavetaBusy(false);
    }
  }

  async function fecharTurno(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!openSession) return;
    const parsed = parseLocalizedDecimal(String(new FormData(event.currentTarget).get('countedCash') ?? ''));
    if (parsed == null || parsed < 0) {
      setGavetaErro('Informe o dinheiro contado.');
      return;
    }
    setGavetaBusy(true);
    setGavetaErro(null);
    try {
      await apiFetch(`cash/sessions/${openSession.id}/close`, {
        method: 'POST',
        body: JSON.stringify({ countedCash: parsed }),
      });
      setPainel(null);
      setMessage('Caixa fechado.');
      await reload();
      focarBusca('fluxo');
    } catch (error) {
      setGavetaErro(describeFailure(error, 'Não foi possível fechar o caixa.'));
    } finally {
      setGavetaBusy(false);
    }
  }

  const atalhoHandlers = Object.fromEntries(PDV_SHORTCUTS.map((item) => [item.key, () => acaoAtalho(item.key)]));
  useShortcuts('pdv', { ...atalhoHandlers, 'Ctrl+s': () => undefined, 'Ctrl+p': () => undefined, D: () => acaoAtalho('D') });
  useShortcuts(
    'modal',
    {
      Esc: fecharPainel,
      ...(painel === 'remove' ? { Enter: confirmarRemocao } : {}),
      ...(painel === 'cancel' ? { Enter: () => void confirmarCancelamento() } : {}),
      ...(painel === 'espera'
        ? Object.fromEntries(
            held.slice(0, 9).map((sale, index) => [
              String(index + 1),
              () => {
                setPainel(null);
                void restoreSale(sale.id);
              },
            ]),
          )
        : {}),
    },
    painel !== null,
  );
  useEffect(() => {
    if (painel !== 'espera' && painel !== 'sync') return;
    const id = painel === 'espera' ? 'pdv-espera' : 'pdv-sync';
    const timer = window.setTimeout(() => document.getElementById(id)?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [painel]);
  useEffect(() => {
    if (!flashId) return;
    const timer = window.setTimeout(() => setFlashId(null), 700);
    return () => window.clearTimeout(timer);
  }, [flashId]);
  const cloud = useSyncStatus(() => {
    void loadSales()
      .then((orders) => {
        setCupons(orders.filter((order) => (order.channel ?? 'ORDER') === 'COUNTER'));
        setCuponsLocais(salesLoadedFromCache());
      })
      .catch(() => undefined);
  });
  const cloudLabel = syncLabel(cloud);

  if (!data && sync.products.length === 0) {
    return (
      <div className="space-y-4">
        <PageHeader
          title="PDV"
          description="Bipe, receba e emita a NFC-e neste balcão. Varejo presencial ou entrega local. Sem correio e sem transportadora."
        />
        {error ? (
          <ErrorState message={error} onRetry={reload} />
        ) : (
          <LoadingState label="Carregando balcão..." />
        )}
      </div>
    );
  }

  const atalhos: AtalhoPdv[] = PDV_SHORTCUTS.filter((item) => /^F\d/.test(item.key) || item.key === 'Esc').map((item) => ({
    tecla: item.label,
    nome: item.description,
    icon: iconeAtalho[item.key] ?? IconSearch,
    run: () => acaoAtalho(item.key),
  }));
  const linhaAlvo = cart.find((line) => line.product.id === selectedId) ?? cart.at(-1) ?? null;

  return (
    <div className="flex h-[calc(100dvh-6.5rem)] min-h-0 flex-col gap-2">
      <PageHeader
        title="PDV"
        description="Bipe, receba e emita a NFC-e neste balcão. Varejo presencial ou entrega local. Sem correio e sem transportadora."
        actions={
          <div role="tablist" aria-label="Seções do PDV" className="flex gap-2">
            <button
              type="button"
              role="tab"
              aria-selected={aba === 'venda'}
              className={cn(
                'min-h-10 rounded-full px-4 text-sm font-medium',
                aba === 'venda' ? 'bg-primary text-on-primary' : 'border border-border text-foreground',
              )}
              onClick={() => setAba('venda')}
            >
              Venda atual
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={aba === 'historico'}
              className={cn(
                'min-h-10 rounded-full px-4 text-sm font-medium',
                aba === 'historico' ? 'bg-primary text-on-primary' : 'border border-border text-foreground',
              )}
              onClick={() => setAba('historico')}
            >
              Histórico de cupons
            </button>
          </div>
        }
      />
      {cloudLabel ? <InlineAlert tone={cloud?.phase === 'offline' || cloud?.maintenance ? 'danger' : 'neutral'}>{cloudLabel}</InlineAlert> : null}
      {error ? <ErrorState message={error} onRetry={reload} /> : null}
      {failure ? <InlineAlert tone="danger">{failure}</InlineAlert> : null}
      {message ? <InlineAlert tone="success">{message}</InlineAlert> : null}
      {offlineCatalog ? (
        <InlineAlert tone="danger">
          Sem rede. A busca usa o catálogo salvo neste caixa. Reserva, pagamento e NFC-e seguem quando a internet voltar.
        </InlineAlert>
      ) : null}
      {queuedCount > 0 ? (
        <p className="text-sm text-muted">
          {queuedCount === 1 ? '1 pré-venda' : `${queuedCount} pré-vendas`} neste caixa, aguardando a rede para reservar.
        </p>
      ) : null}
      {aba === 'historico' ? (
        <section className="min-h-0 flex-1 overflow-auto rounded-xl border border-border bg-surface p-4">
          <h2 className="text-sm font-semibold">Cupons deste caixa</h2>
          {cuponsLocais ? (
            <p className="mt-1 text-sm text-muted">A lista é a cópia salva neste navegador. Reimprimir continua na API.</p>
          ) : (
            <p className="mt-1 text-sm text-muted">A troca de aba não recarrega a página.</p>
          )}
          {cupons.length === 0 ? (
            <p className="mt-4 text-sm text-muted">Nenhum cupom de balcão nesta lista.</p>
          ) : (
            <ul className="mt-3 divide-y divide-border">
              {cupons.map((cupom) => (
                <li key={cupom.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <span>
                    <span className="block font-medium">{cupom.number}</span>
                    <span className="block text-xs text-muted">
                      {cupom.customerName ?? 'Consumidor'}
                      {cupom.createdAt ? ` · ${formatDate(cupom.createdAt)}` : ''} · {rotuloFiscal(cupom.fiscalStatus)}
                      {pendingOnOtherComputers(cupom.replicaSyncedAt, Boolean(cloud?.configured))
                        ? ' · ainda não chegou aos outros caixas'
                        : ''}
                    </span>
                  </span>
                  <span className="text-2xl font-semibold tracking-tight">{formatCurrency(cupom.total)}</span>
                  <span className="flex flex-wrap gap-2">
                    {cupom.status === 'CONFIRMED' && cupom.fiscalStatus !== 'AUTHORIZED' ? (
                      <Button
                        type="button"
                        disabled={saving}
                        onClick={() =>
                          void emitirNfce(cupom.id, cupom.number).catch((error: unknown) => {
                            setFailure(describeFailure(error, 'Não foi possível emitir a NFC-e.'));
                          })
                        }
                      >
                        Emitir NFC-e
                      </Button>
                    ) : null}
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() =>
                        void spoolReceipt(cupom.id).then((printed) => {
                          if (!printed.printed) window.open(`/imprimir/venda/${cupom.id}?kind=RECEIPT`, '_blank', 'noopener');
                        })
                      }
                    >
                      Reimprimir
                    </Button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}
      {data && aba === 'venda' ? (
        <>
          <ModalPagamentoPDV
            ref={pagamentoRef}
            aberto={pagamento}
            total={valorDaVenda()}
            salvando={saving}
            formaInicial={pagamentoSeed.forma}
            dinheiroInicial={pagamentoSeed.dinheiro}
            cartaoInicial={pagamentoSeed.cartao}
            pixInicial={pagamentoSeed.pix}
            rotuloCartao={pagamentoSeed.rotuloCartao}
            onFechar={() => {
              setPagamento(false);
              focarBusca('acao');
            }}
            onConcluir={(pagamentos) => void fecharVenda(pagamentos)}
          />
          <Modal
            open={painel === 'help'}
            title="Atalhos do balcão"
            description="Lançar um item devolve o cursor à busca e limpa o campo, esteja ele onde estiver. Fechar uma janela não puxa o cursor se você estiver em outro campo. 3*código lança essa quantidade. *5 vale só para o próximo item. KG, G, L e ML pedem a quantidade. Preço zero pede o preço. Enter lança."
            onClose={fecharPainel}
          >
            <ul className="grid gap-2 sm:grid-cols-2">
              {PDV_SHORTCUTS.map((item) => (
                <li key={item.id} className="flex items-center gap-3 rounded-lg border border-border px-3 py-2 text-sm">
                  <span className="w-16 shrink-0 font-semibold text-primary">{item.label}</span>
                  <span>{item.description}</span>
                </li>
              ))}
            </ul>
          </Modal>
          <Modal
            open={painel === 'espera'}
            title="Vendas em espera"
            description="Digite o número da venda para retomá-la. Esc volta à busca."
            onClose={fecharPainel}
          >
            <ol id="pdv-espera" tabIndex={-1} className="space-y-2 outline-none">
              {held.length === 0 ? <li className="text-sm text-muted">Nenhuma venda em espera.</li> : null}
              {held.slice(0, 9).map((sale, index) => (
                <li key={sale.id}>
                  <Button type="button" variant="secondary" className="min-h-11 w-full justify-start" onClick={() => void restoreSale(sale.id)}>
                    {index + 1}. {sale.label}
                  </Button>
                </li>
              ))}
            </ol>
          </Modal>
          <Modal
            open={painel === 'sync'}
            title="Pendências"
            description="Somente leitura. Nada é reenviado por aqui."
            onClose={fecharPainel}
          >
            <div id="pdv-sync" tabIndex={-1} className="space-y-2 text-sm outline-none">
              <p>{cloudLabel ?? 'Nada pendente na nuvem.'}</p>
              <p>
                {queuedCount === 1 ? '1 pré-venda' : `${queuedCount} pré-vendas`} neste caixa, aguardando a rede.
              </p>
              {cloud?.lastError ? <p className="text-danger">{cloud.lastError}</p> : null}
              {cloud?.alerts.map((alert) => (
                <p key={`${alert.kind}-${alert.createdAt}`} className="text-muted">
                  {alert.kind === 'payment' ? 'Pagamento' : 'Estoque'}: {alert.reason}
                </p>
              ))}
            </div>
          </Modal>
          <ConfirmModal
            open={painel === 'remove'}
            title="Tirar item"
            description={linhaAlvo ? `Tirar ${linhaAlvo.product.name} desta venda?` : 'Tirar o item desta venda?'}
            confirmLabel="Tirar"
            danger
            onClose={fecharPainel}
            onConfirm={confirmarRemocao}
          />
          <ConfirmModal
            open={painel === 'cancel'}
            title="Cancelar venda"
            description={
              pedidoReservado
                ? 'A nota já está reservada. Cancelar devolve o estoque e limpa o balcão.'
                : 'Isso tira os itens deste balcão. A venda ainda não foi gravada.'
            }
            confirmLabel="Cancelar venda"
            submitting={saving}
            danger
            onClose={fecharPainel}
            onConfirm={() => void confirmarCancelamento()}
          />
          <Modal
            open={painel === 'move'}
            title="Sangria ou suprimento"
            description="Sangria tira dinheiro da gaveta. Suprimento coloca, por exemplo troco trazido do banco."
            onClose={fecharPainel}
            footer={
              <>
                <Button variant="secondary" onClick={fecharPainel} disabled={gavetaBusy}>
                  Voltar
                </Button>
                <Button type="submit" form="pdv-cash-move" disabled={gavetaBusy || !openSession}>
                  {gavetaBusy ? 'Salvando...' : 'Registrar'}
                </Button>
              </>
            }
          >
            {gavetaErro ? <InlineAlert tone="danger">{gavetaErro}</InlineAlert> : null}
            <form id="pdv-cash-move" className="grid gap-3" onSubmit={(event) => void registrarMovimento(event)}>
              <Field id="pdv-move-kind" label="Movimento">
                <Select id="pdv-move-kind" name="kind" defaultValue="WITHDRAWAL">
                  <option value="WITHDRAWAL">Sangria</option>
                  <option value="SUPPLY">Suprimento</option>
                </Select>
              </Field>
              <Field id="pdv-move-amount" label="Valor">
                <Input id="pdv-move-amount" name="amount" inputMode="decimal" required autoFocus placeholder="0,00" />
              </Field>
              <Field id="pdv-move-reason" label="Motivo">
                <Input id="pdv-move-reason" name="reason" required />
              </Field>
            </form>
          </Modal>
          <Modal
            open={painel === 'open'}
            title="Abrir caixa"
            description="Informe o fundo de troco e o terminal. Esse valor já está na gaveta, não é venda."
            onClose={fecharPainel}
            footer={
              <>
                <Button variant="secondary" onClick={fecharPainel} disabled={gavetaBusy}>
                  Voltar
                </Button>
                <Button type="submit" form="pdv-cash-open" disabled={gavetaBusy || !registerId}>
                  {gavetaBusy ? 'Abrindo...' : 'Abrir caixa'}
                </Button>
              </>
            }
          >
            {gavetaErro ? <InlineAlert tone="danger">{gavetaErro}</InlineAlert> : null}
            {(data?.registers.length ?? 0) === 0 ? (
              <p className="text-sm text-muted">Crie um terminal no Caixa antes de abrir o turno.</p>
            ) : (
              <form id="pdv-cash-open" className="grid gap-3" onSubmit={(event) => void abrirTurno(event)}>
                <Field id="pdv-cash-register" label="Terminal">
                  <Select id="pdv-cash-register" value={registerId} onChange={(event) => setRegisterId(event.target.value)}>
                    {data?.registers.map((register) => (
                      <option key={register.id} value={register.id}>
                        {register.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field id="pdv-opening-amount" label="Fundo de troco">
                  <Input id="pdv-opening-amount" name="openingAmount" inputMode="decimal" autoFocus placeholder="0,00" />
                </Field>
              </form>
            )}
          </Modal>
          <Modal
            open={painel === 'close'}
            title="Fechar caixa"
            description="Conte só o dinheiro da gaveta. Pix e cartão não entram nessa conta."
            onClose={fecharPainel}
            footer={
              <>
                <Button variant="secondary" onClick={fecharPainel} disabled={gavetaBusy}>
                  Voltar
                </Button>
                <Button type="submit" form="pdv-cash-close" disabled={gavetaBusy || !openSession}>
                  {gavetaBusy ? 'Fechando...' : 'Fechar caixa'}
                </Button>
              </>
            }
          >
            {gavetaErro ? <InlineAlert tone="danger">{gavetaErro}</InlineAlert> : null}
            <form id="pdv-cash-close" className="grid gap-3" onSubmit={(event) => void fecharTurno(event)}>
              <Field id="pdv-counted-cash" label="Dinheiro contado">
                <Input id="pdv-counted-cash" name="countedCash" inputMode="decimal" required autoFocus placeholder="0,00" />
              </Field>
            </form>
          </Modal>
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-border bg-surface shadow-card">
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 bg-primary px-4 py-3 text-on-primary">
              <div>
                <p className="text-sm font-semibold">{access.user?.organization?.name ?? warehouseRow?.name ?? 'PDV'}</p>
                <p className="text-xs text-on-primary/80">Mod. venda · {warehouseRow?.name ?? 'Escolha o depósito'}</p>
              </div>
              <div className="text-right text-sm">
                <p>Operador {access.user?.name ?? '—'}</p>
                <p className="text-xs text-on-primary/80">Vendedor {access.user?.name ?? '—'}</p>
              </div>
            </div>
            <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-[minmax(0,1fr)_minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_22rem] lg:grid-rows-[minmax(0,1fr)]">
              <aside className="flex min-h-0 flex-col overflow-x-hidden overflow-y-auto border-b lg:col-start-2 lg:row-start-1 lg:border-b-0 lg:border-l">
                <div className="px-3 py-2">
                <BuscaProdutoPDV
                  ref={buscaRef}
                  compact
                  onFoco={() => setAlvo('codigo')}
                  onProdutoSelecionado={confirmarLeitura}
                  onDestaque={setBuscaPreview}
                  onSubirGrade={() => moverGrade(-1)}
                  onNaoEncontrado={(texto) => {
                    if (texto.trim().length < 2) return;
                    beepErro();
                    setFailure(`Nenhum produto para “${texto}”. O cadastro rápido fica de fora: a nota exige NCM e não há padrão fiscal para item avulso.`);
                  }}
                  detalhe={(product) =>
                    [
                      product.brand,
                      product.sku,
                      addressOf(product, warehouse, data.stock, data.locations),
                      availableOf(product, warehouse, data.stock) == null
                        ? null
                        : `${formatNumber(availableOf(product, warehouse, data.stock))} disponível`,
                    ]
                      .filter(Boolean)
                      .join(' · ')
                  }
                />
                <div className="mt-2 grid grid-cols-[minmax(0,1fr)_auto] gap-2">
                  <Field id="pdv-price" label="Preço R$">
                    <Input
                      id="pdv-price"
                      className="text-right font-semibold"
                      inputMode="decimal"
                      placeholder={
                        preview
                          ? formatNumber(resolvedPrices[preview.id]?.unitPrice ?? preview.price ?? 0)
                          : '0,00'
                      }
                      value={precoPainel}
                      onPointerDown={() => setAlvo('preco')}
                      onFocus={() => setAlvo('preco')}
                      onChange={(event) => definirPreco(event.target.value)}
                    />
                  </Field>
                  <Field id="pdv-qty" label="Quantidade">
                    <div className="flex gap-1">
                      <Input
                        id="pdv-qty"
                        className="w-16 text-right font-semibold"
                        inputMode="decimal"
                        value={quantidadePainel}
                        onPointerDown={() => setAlvo('qtd')}
                        onFocus={() => setAlvo('qtd')}
                        onChange={(event) => definirQuantidade(event.target.value)}
                      />
                      <Button
                        type="button"
                        variant="secondary"
                        className="min-h-11 min-w-9 cursor-pointer px-0"
                        onClick={() => ajustarQuantidade(-1)}
                      >
                        −
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        className="min-h-11 min-w-9 cursor-pointer px-0"
                        onClick={() => ajustarQuantidade(1)}
                      >
                        +
                      </Button>
                    </div>
                  </Field>
                  {preview ? (
                    <div className="col-span-2">
                      <ProductFacts
                        product={preview}
                        price={resolvedPrices[preview.id]?.unitPrice ?? preview.price ?? 0}
                        address={addressOf(preview, warehouse, data.stock, data.locations)}
                        available={availableOf(preview, warehouse, data.stock)}
                        notice={stockNotice(preview, warehouse, data.stock)}
                        supplier={supplierByProduct.get(preview.id) ?? null}
                      />
                    </div>
                  ) : (
                    <p className="col-span-2 text-xs text-muted">Em branco, o preço sai da tabela da loja.</p>
                  )}
                </div>
                </div>
                <div className="space-y-1 border-t bg-surface px-3 py-1.5">
                  <div className="grid grid-cols-2 gap-1">
                    <button
                      type="button"
                      className="min-h-8 cursor-pointer rounded-lg border border-border text-xs font-semibold"
                      onClick={alternarSom}
                    >
                      {somLigado ? 'Som ligado' : 'Som mudo'}
                    </button>
                    <button
                      type="button"
                      className="min-h-8 cursor-pointer rounded-lg border border-border text-xs font-semibold"
                      onClick={alternarTeclado}
                    >
                      {tecladoVisivel ? 'Ocultar teclado' : 'Mostrar teclado'}
                    </button>
                    <button
                      type="button"
                      className="col-span-2 min-h-8 cursor-pointer rounded-lg border border-border text-xs font-semibold"
                      onClick={alternarFoco}
                    >
                      {focoAutomatico ? 'Foco automático' : 'Foco livre'}
                    </button>
                  </div>
                  {tecladoVisivel ? (
                  <div className="grid grid-cols-3 gap-1">
                    {['7', '8', '9', '4', '5', '6', '1', '2', '3', ',', '0', '⌫', 'C', 'OK'].map((key) => (
                      <button
                        key={key}
                        type="button"
                        className={cn(
                          'min-h-8 cursor-pointer select-none rounded-lg border border-border bg-surface text-sm font-semibold hover:border-primary',
                          key === 'OK' && 'col-span-2 bg-primary text-on-primary',
                        )}
                        tabIndex={key === 'OK' ? 0 : -1}
                        onMouseDown={prepararClique}
                        onClick={() => digitar(key)}
                      >
                        {key === 'OK' ? 'Lançar' : key}
                      </button>
                    ))}
                  </div>
                  ) : (
                    <div className="px-1 py-3">
                      <p className="text-xs font-medium uppercase tracking-wide text-muted">Último item</p>
                      <p className="text-2xl font-semibold">{ultimo?.name ?? 'Nenhum item lido'}</p>
                      {ultimo ? (
                        <p className="text-sm text-muted">
                          {ultimo.sku || ultimo.barcode || ultimo.unit} · {formatCurrency(ultimo.price ?? 0)}
                        </p>
                      ) : null}
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-1.5">
                    {atalhos.map((atalho) => (
                      <AtalhoButton key={atalho.tecla} atalho={atalho} />
                    ))}
                  </div>
                </div>
              </aside>
              <div className="flex min-h-0 min-w-0 flex-col lg:col-start-1 lg:row-start-1">
                {held.length > 0 ? (
                  <ul className="divide-y border-b">
                    {held.map((sale, index) => (
                      <li key={sale.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                        <span>
                          <span className="block font-medium">{index + 1}. {sale.label}</span>
                          <span className="block text-xs text-muted">Em espera · Alt+E e o número</span>
                        </span>
                        <Button type="button" variant="secondary" className="min-h-11" onClick={() => void restoreSale(sale.id)}>
                          Recuperar
                        </Button>
                      </li>
                    ))}
                  </ul>
                ) : null}
                <div className="min-h-0 flex-1 overflow-auto">
                  <table className="w-full min-w-[40rem] text-sm">
                    <thead className="sticky top-0 z-10 bg-surface-subtle text-xs font-medium uppercase tracking-wide text-muted">
                      <tr>
                        <th className="px-3 py-2 text-left font-medium">Item</th>
                        <th className="px-3 py-2 text-left font-medium">Cód.</th>
                        <th className="px-3 py-2 text-left font-medium">Descrição</th>
                        <th className="px-3 py-2 text-right font-medium">Qtde.</th>
                        <th className="px-3 py-2 text-right font-medium">De</th>
                        <th className="px-3 py-2 text-right font-medium">Por</th>
                        <th className="px-3 py-2 text-right font-medium">Desconto</th>
                        <th className="px-3 py-2" />
                      </tr>
                    </thead>
                    <tbody>
                      {pricedCart.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="px-3 py-10 text-center text-muted">
                            Nenhum item. Busque o produto e lance a quantidade.
                          </td>
                        </tr>
                      ) : (
                        pricedCart.map((line, index) => {
                          const notice = stockNotice(line.product, warehouse, data.stock);
                          return (
                            <tr
                              key={line.product.id}
                              id={`pdv-linha-${line.product.id}`}
                              tabIndex={0}
                              className={cn(
                                'cursor-pointer border-t align-top transition-colors outline-none hover:bg-surface-subtle focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary',
                                line.product.id === selectedId && 'bg-primary-soft ring-2 ring-inset ring-primary',
                                line.product.id === flashId && 'bg-success-soft',
                              )}
                              onClick={() => {
                                setSelectedId(line.product.id);
                                setBuscaPreview(null);
                              }}
                            >
                              <td className="px-3 py-2 tabular-nums">{String(index + 1).padStart(4, '0')}</td>
                              <td className="px-3 py-2">{line.product.sku || line.product.barcode || '—'}</td>
                              <td className="px-3 py-2">
                                <span className="block font-medium">{line.product.name}</span>
                                {notice ? <span className="block text-xs font-medium text-danger">{notice}</span> : null}
                                <LineProfit resolved={resolvedPrices[line.product.id]} />
                                {data.packages.some((item) => item.productId === line.product.id) ? (
                                  <Select
                                    aria-label={`Embalagem de ${line.product.name}`}
                                    className="mt-1"
                                    value={line.packageId}
                                    onClick={(event) => event.stopPropagation()}
                                    onChange={(event) =>
                                      setCart((current) =>
                                        current.map((item) =>
                                          item.product.id === line.product.id
                                            ? { ...item, packageId: event.target.value }
                                            : item,
                                        ),
                                      )
                                    }
                                  >
                                    <option value="">Unidade base</option>
                                    {data.packages
                                      .filter((productPackage) => productPackage.productId === line.product.id)
                                      .map((productPackage) => (
                                        <option key={productPackage.id} value={productPackage.id}>
                                          {productPackage.name} × {productPackage.factor}
                                        </option>
                                      ))}
                                  </Select>
                                ) : null}
                              </td>
                              <td className="px-3 py-2 text-right">
                                <Input
                                  className="ml-auto w-20 text-right"
                                  inputMode="decimal"
                                  aria-label={`Quantidade de ${line.product.name}`}
                                  value={line.quantity}
                                  onClick={(event) => event.stopPropagation()}
                                  onFocus={() => {
                                    setSelectedId(line.product.id);
                                    setAlvo('qtd');
                                  }}
                                  onChange={(event) =>
                                    setCart((current) =>
                                      current.map((item) =>
                                        item.product.id === line.product.id
                                          ? { ...item, quantity: event.target.value }
                                          : item,
                                      ),
                                    )
                                  }
                                />
                              </td>
                              <td className="px-3 py-2 text-right tabular-nums">{formatNumber(line.quote.listPrice)}</td>
                              <td className="px-3 py-2 text-right tabular-nums">{formatNumber(line.unit)}</td>
                              <td className="px-3 py-2 text-right">
                                <Input
                                  className="ml-auto w-20 text-right"
                                  inputMode="decimal"
                                  aria-label={`Desconto de ${line.product.name}`}
                                  placeholder={
                                    discountOverride.allowed
                                      ? '%'
                                      : line.quote.cap > 0
                                        ? `até ${formatNumber(line.quote.cap)}%`
                                        : '%'
                                  }
                                  disabled={!discountOverride.allowed && line.quote.cap <= 0}
                                  value={line.discount}
                                  onClick={(event) => event.stopPropagation()}
                                  onChange={(event) => {
                                    const next = event.target.value;
                                    const parsed = percent(next);
                                    const capped =
                                      !discountOverride.allowed && parsed > line.quote.cap
                                        ? String(line.quote.cap)
                                        : parsed > 100
                                          ? '100'
                                          : next;
                                    setCart((current) =>
                                      current.map((item) =>
                                        item.product.id === line.product.id ? { ...item, discount: capped } : item,
                                      ),
                                    );
                                  }}
                                />
                              </td>
                              <td className="px-3 py-2 text-right">
                                <Button
                                  variant="ghost"
                                  className="min-h-11 px-3"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    setCart((current) => current.filter((item) => item.product.id !== line.product.id));
                                  }}
                                >
                                  Tirar
                                </Button>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
                <div className="grid shrink-0 gap-2 border-t p-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_12rem_auto] lg:items-end">
                  <div className="contents">
                    <Field id="pdv-warehouse" label="Depósito">
                      <Select
                        id="pdv-warehouse"
                        value={warehouse}
                        disabled={Boolean(sessionWarehouseId)}
                        onChange={(event) => {
                          setWarehouseEscolhido(event.target.value);
                          gravarMemoriaBalcao({ warehouseId: event.target.value, customerId });
                        }}
                      >
                        {(data?.warehouses ?? []).map((item: WarehouseView) => (
                          <option key={item.id} value={item.id}>
                            {item.name}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field id="pdv-customer" label="Cliente">
                      <Select
                        id="pdv-customer"
                        value={customerId}
                        onChange={(event) => {
                          setCustomerEscolhido(event.target.value);
                          gravarMemoriaBalcao({ warehouseId: warehouse, customerId: event.target.value });
                        }}
                      >
                        <option value="">Consumidor</option>
                        {(data?.customers ?? []).map((customer: CustomerView) => (
                          <option key={customer.id} value={customer.id}>
                            {customer.name}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field id="pdv-order-discount" label="Desconto (%)">
                      <Input
                        id="pdv-order-discount"
                        inputMode="decimal"
                        placeholder="0"
                        value={orderDiscount}
                        onChange={(event) => {
                          const parsed = percent(event.target.value);
                          setOrderDiscount(parsed > 100 ? '100' : event.target.value);
                        }}
                      />
                    </Field>
                  </div>
                  <div className="text-right">
                    {subtotal > total ? <p className="text-xs text-muted">Tabela {formatCurrency(subtotal)}</p> : null}
                    {ultimo ? <p className="truncate text-lg font-semibold">{ultimo.name}</p> : null}
                    {trocoAviso != null ? (
                      <p className="text-3xl font-semibold text-success tabular-nums">Troco {formatCurrency(trocoAviso)}</p>
                    ) : null}
                    <p className="text-xs font-medium uppercase tracking-wide text-muted">Total a pagar</p>
                    <p className="text-4xl font-semibold tracking-tight tabular-nums">{formatCurrency(valorDaVenda())}</p>
                    <CartProfit profits={pricedCart.map((line) => resolvedPrices[line.product.id]?.lineProfit)} />
                  </div>
                </div>
                {interstate ? (
                  <p className="px-4 pb-2 text-xs text-danger">NFC-e é só interna. Este cliente é de outro estado: emita NF-e em Vendas.</p>
                ) : null}
                {overNfceLimit ? (
                  <p className="px-4 pb-2 text-xs text-danger">
                    O valor passa do limite da NFC-e ({formatCurrency(nfceLimit)}). Emita NF-e em Vendas.
                  </p>
                ) : null}
                <div className="grid shrink-0 gap-2 border-t p-3 sm:grid-cols-2 lg:grid-cols-4 [&_button]:cursor-pointer">
                  <Button type="button" className="min-h-11" disabled={(!cart.length && !pedidoReservado) || saving} onClick={() => void emitirNota()}>
                    {saving ? 'Emitindo...' : 'Emitir nota ao caixa'}
                    <Selo>Alt+N</Selo>
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    className="min-h-11"
                    disabled={(!cart.length && !pedidoReservado) || saving || interstate || overNfceLimit}
                    onClick={() => abrirPagamento()}
                  >
                    Pagamento <Selo>F10</Selo>
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    className="min-h-11 bg-success-soft text-success"
                    disabled={(!cart.length && !pedidoReservado) || saving || interstate || overNfceLimit}
                    onClick={() => abrirRecebimento('DINHEIRO')}
                  >
                    Dinheiro com troco <Selo>Alt+1</Selo>
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    className="min-h-11 bg-success-soft text-success"
                    disabled={(!cart.length && !pedidoReservado) || saving || interstate || overNfceLimit}
                    onClick={() => abrirRecebimento('DINHEIRO', { dinheiro: moneyInput(valorDaVenda()) })}
                  >
                    Dinheiro sem troco <Selo>Alt+2</Selo>
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    className="min-h-11"
                    disabled={(!cart.length && !pedidoReservado) || saving || interstate || overNfceLimit}
                    onClick={() => abrirRecebimento('PIX', { pix: moneyInput(valorDaVenda()) })}
                  >
                    Pix <Selo>Alt+3</Selo>
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    className="min-h-11 bg-warning-soft text-warning"
                    disabled={(!cart.length && !pedidoReservado) || saving || interstate || overNfceLimit}
                    onClick={() =>
                      abrirRecebimento('CARTAO', { cartao: moneyInput(valorDaVenda()), rotuloCartao: 'Cartão de crédito' })
                    }
                  >
                    Cartão de crédito <Selo>Alt+4</Selo>
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    className="min-h-11 bg-warning-soft text-warning"
                    disabled={(!cart.length && !pedidoReservado) || saving || interstate || overNfceLimit}
                    onClick={() =>
                      abrirRecebimento('CARTAO', { cartao: moneyInput(valorDaVenda()), rotuloCartao: 'Cartão de débito' })
                    }
                  >
                    Cartão de débito <Selo>Alt+5</Selo>
                  </Button>
                  <Button type="button" variant="secondary" className="min-h-11" disabled={cart.length === 0 && held.length === 0} onClick={() => void holdSale()}>
                    Espera <Selo>Alt+E</Selo>
                  </Button>
                </div>
                <p className="shrink-0 px-4 py-2 text-xs text-muted">
                  A nota reserva o estoque e o caixa recebe depois. O Pix gera o QR da chave cadastrada em Empresa. O cartão continua na maquininha.
                </p>
              </div>

            </div>
          </div>

        </>
      ) : null}
    </div>
  );
}

function Selo({ children }: { children: string }): React.ReactNode {
  return (
    <span className="ml-2 rounded border border-current/30 px-1 text-[10px] font-semibold tracking-wide opacity-80">
      {children}
    </span>
  );
}

const MEMORIA_VAZIA = { warehouseId: '', customerId: '' };
let memoriaCache = MEMORIA_VAZIA;

function lerMemoriaBalcao(): { warehouseId: string; customerId: string } {
  try {
    const raw = localStorage.getItem('kommex-pdv-memoria');
    if (!raw) return MEMORIA_VAZIA;
    const parsed = JSON.parse(raw) as { warehouseId?: string; customerId?: string };
    const next = { warehouseId: parsed.warehouseId ?? '', customerId: parsed.customerId ?? '' };
    if (next.warehouseId === memoriaCache.warehouseId && next.customerId === memoriaCache.customerId) return memoriaCache;
    memoriaCache = next;
    return memoriaCache;
  } catch {
    return memoriaCache;
  }
}

function gravarMemoriaBalcao(next: { warehouseId: string; customerId: string }): void {
  memoriaCache = next;
  try {
    localStorage.setItem('kommex-pdv-memoria', JSON.stringify(next));
  } catch {
    return;
  }
  window.dispatchEvent(new Event('kommex-pdv-memoria'));
}

function useMemoriaBalcao(): { warehouseId: string; customerId: string } {
  return useSyncExternalStore(
    (notify) => {
      window.addEventListener('kommex-pdv-memoria', notify);
      return () => window.removeEventListener('kommex-pdv-memoria', notify);
    },
    lerMemoriaBalcao,
    () => MEMORIA_VAZIA,
  );
}

function useFlag(chave: string): [boolean, () => void] {
  const ligado = useSyncExternalStore(
    (notify) => {
      window.addEventListener(chave, notify);
      return () => window.removeEventListener(chave, notify);
    },
    () => {
      try {
        return localStorage.getItem(chave) !== '0';
      } catch {
        return true;
      }
    },
    () => true,
  );
  const alternar = () => {
    try {
      localStorage.setItem(chave, ligado ? '0' : '1');
    } catch {
      return;
    }
    window.dispatchEvent(new Event(chave));
  };
  return [ligado, alternar];
}

function prepararClique(event: MouseEvent<HTMLButtonElement>): void {
  if (event.button !== 0) return;
  event.preventDefault();
}

function AtalhoButton({ atalho }: { atalho: AtalhoPdv }): React.ReactNode {
  const Icon = atalho.icon;
  return (
    <button
      type="button"
      className="flex min-h-8 cursor-pointer select-none items-center gap-1.5 rounded-lg border border-border bg-surface px-2 text-left text-xs font-semibold hover:border-primary"
      onClick={atalho.run}
    >
      <Icon className="size-4 shrink-0 text-primary" aria-hidden="true" />
      <span>
        <span className="text-primary">{atalho.tecla}</span>
        <span className="text-muted"> - </span>
        {atalho.nome}
      </span>
    </button>
  );
}

function ProductFacts({
  product,
  price,
  address,
  available,
  notice,
  supplier,
}: {
  product: ProductView;
  price: number;
  address: string | null;
  available: number | null;
  notice: string | null;
  supplier: string | null;
}): React.ReactNode {
  const facts = [
    ['Marca', product.brand],
    ['Categoria', product.category],
    ['Unidade', product.unit],
    ['SKU', product.sku],
    ['Código de barras', product.barcode],
    ['Endereço', address],
    ['Disponível', available === null ? null : formatNumber(available)],
    ['Fornecedor', supplier],
  ] as const;
  return (
    <div className="mt-3 space-y-3">
      <div>
        <p className="font-semibold">{product.name}</p>
        <p className="text-sm text-muted">{formatCurrency(price)}</p>
        {notice ? <p className="mt-2 text-sm font-medium text-danger">{notice}</p> : null}
      </div>
      <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-muted">{label}</dt>
            <dd className="font-medium">{value || 'Não informado'}</dd>
          </div>
        ))}
      </dl>
      {product.notes ? <p className="text-sm text-muted">{product.notes}</p> : null}
    </div>
  );
}

function LineProfit({
  resolved,
}: {
  resolved?: { lineProfit?: string | null; belowCost?: boolean };
}): React.ReactNode {
  if (!resolved) return null;
  if (!resolved.lineProfit) {
    return <span className="block text-xs text-muted">Sem custo, o lucro fica em branco.</span>;
  }
  return (
    <span className={`block text-xs font-medium ${resolved.belowCost ? 'text-danger' : 'text-muted'}`}>
      {resolved.belowCost ? 'Prejuízo' : 'Lucro'} {formatCurrency(Math.abs(Number(resolved.lineProfit)))}
    </span>
  );
}

function CartProfit({ profits }: { profits: Array<string | null | undefined> }): React.ReactNode {
  if (!profits.length) return null;
  if (profits.some((value) => value == null)) {
    return <p className="text-xs text-muted">Falta custo em algum item. O lucro da venda fica incompleto.</p>;
  }
  const cents = profits.reduce((sum, value) => sum + Math.round(Number(value) * 100), 0);
  const total = cents / 100;
  return (
    <p className={`text-xs font-medium ${total < 0 ? 'text-danger' : 'text-muted'}`}>
      {total < 0 ? 'Prejuízo da venda' : 'Lucro da venda'} {formatCurrency(Math.abs(total))}
    </p>
  );
}

function lastSuppliers(orders: PurchaseOrderView[]): Map<string, string> {
  const received = new Map<string, string>();
  const any = new Map<string, string>();
  for (const order of orders) {
    if (!order.supplierName) continue;
    for (const item of order.items) {
      if (!any.has(item.productId)) any.set(item.productId, order.supplierName);
      if (order.status === 'RECEIVED' && !received.has(item.productId)) {
        received.set(item.productId, order.supplierName);
      }
    }
  }
  return new Map([...any, ...received]);
}

function saleLine(
  line: {
    product: { id: string };
    quantity: string;
    unitPrice: string;
    discount: string;
    packageId: string;
    quote: { cap: number };
  },
  canOverride: boolean,
) {
  const rawPercent = percent(line.discount);
  const itemPercent = canOverride ? rawPercent : Math.min(rawPercent, line.quote.cap);
  const typedPrice = parseLocalizedDecimal(line.unitPrice);
  return {
    productId: line.product.id,
    quantity: parseLocalizedDecimal(line.quantity) ?? 0,
    ...(typedPrice != null ? { unitPrice: typedPrice } : {}),
    ...(itemPercent > 0 ? { discountPercent: roundPercent(itemPercent) } : {}),
    ...(line.packageId ? { packageId: line.packageId } : {}),
  };
}

function percent(value: string): number {
  const parsed = parseLocalizedDecimal(value);
  return parsed == null ? 0 : Math.min(Math.max(parsed, 0), 100);
}

function roundPercent(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function addressOf(
  product: ProductView,
  warehouseId: string,
  stock: StockView[],
  locations: WarehouseLocationView[],
): string | null {
  const balance = stock.find(
    (item) => item.productId === product.id && item.warehouseId === warehouseId,
  );
  const fromStock = balance
    ? formatAddress(balance.locationCode, balance.locationName, [
        balance.locationAisle,
        balance.locationRack,
        balance.locationShelf,
        balance.locationBin,
      ])
    : null;
  if (fromStock) return fromStock;
  const preferred = locations.find((location) => location.id === product.preferredLocationId);
  if (preferred) {
    return formatAddress(preferred.code, preferred.name, [
      preferred.aisle,
      preferred.rack,
      preferred.shelf,
      preferred.bin,
    ]);
  }
  const occupied = locations.find(
    (location) =>
      location.warehouseId === warehouseId &&
      location.occupants.some((occupant) => occupant.productId === product.id),
  );
  if (!occupied) return null;
  return formatAddress(occupied.code, occupied.name, [
    occupied.aisle,
    occupied.rack,
    occupied.shelf,
    occupied.bin,
  ]);
}

function formatAddress(
  code: string | null,
  name: string | null,
  parts: Array<string | null>,
): string | null {
  const place = parts.filter(Boolean).join('-');
  const label = name && name !== code ? name : null;
  const head = [code, label].filter(Boolean).join(' · ');
  if (head && place && place !== code) return `${head} · ${place}`;
  return head || place || null;
}

function stockNotice(product: ProductView, warehouseId: string, stock: StockView[]): string | null {
  const available = availableOf(product, warehouseId, stock);
  if (available == null) return null;
  if (available <= 0) return 'Sem estoque neste depósito.';
  const balance = stock.find(
    (item) => item.productId === product.id && item.warehouseId === warehouseId,
  );
  if (balance?.minimumQuantity != null && available <= balance.minimumQuantity) {
    return `Estoque baixo: ${formatNumber(available)} disponível, mínimo ${formatNumber(balance.minimumQuantity)}.`;
  }
  return null;
}

function moneyInput(value: number): string {
  return value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function availableOf(product: ProductView, warehouseId: string, stock: StockView[]): number | null {
  if (!product.trackStock) return null;
  const balance = stock.find(
    (item) => item.productId === product.id && item.warehouseId === warehouseId,
  );
  return balance?.availableQuantity ?? 0;
}
