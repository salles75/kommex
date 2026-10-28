'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';

import { CodeCapture } from '@/components/catalog/code-capture';
import { IssueSaleNote } from '@/components/fiscal/issue-sale-note';
import { Button } from '@/components/ui/button';
import { ErrorState, InlineAlert, LoadingState } from '@/components/ui/feedback';
import { Field, Input, Select } from '@/components/ui/fields';
import { Modal } from '@/components/ui/modal';
import { PageHeader } from '@/components/ui/page';
import { useAccess, usePermission } from '@/lib/access';
import { ApiError, apiFetch } from '@/lib/api';
import { formatCurrency, formatNumber } from '@/lib/format';
import { parseLocalizedDecimal } from '@/lib/form-utils';
import { findProductByCode } from '@/lib/product-code';
import { searchProducts } from '@/lib/product-search';
import { loadPdv, pdvResource } from '@/lib/screen-data';
import { cn } from '@/lib/styles';
import type {
  CustomerView,
  ProductView,
  PurchaseOrderView,
  StockView,
  WarehouseLocationView,
  WarehouseView,
} from '@/lib/types';
import { useResource } from '@/lib/use-resource';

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
  const issueFiscal = usePermission('fiscal.issue');
  const loader = useCallback(() => loadPdv(), []);
  const { data, error, loading, reload } = useResource(loader, pdvResource);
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
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [customerId, setCustomerId] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [paymentMode, setPaymentMode] = useState<'CASH' | 'CREDIT'>('CASH');
  const [cash, setCash] = useState('');
  const [pix, setPix] = useState('');
  const [card, setCard] = useState('');
  const [orderDiscount, setOrderDiscount] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [lastSaleId, setLastSaleId] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [resolvedPrices, setResolvedPrices] = useState<Record<string, ResolvedPriceView>>({});

  const warehouse = sessionWarehouseId || warehouseId || data?.warehouses[0]?.id || '';
  const matches = useMemo(() => {
    if (!query.trim() || !data) return [];
    return searchProducts(data.products, query, 8);
  }, [data, query]);
  const supplierByProduct = useMemo(() => lastSuppliers(data?.purchases ?? []), [data?.purchases]);
  const preview =
    (query.trim() ? (matches.find((product) => product.id === selectedId) ?? matches[0]) : null) ??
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
          try {
            prices[line.product.id] = await apiFetch<ResolvedPriceView>(
              `pricing/resolve?${params.toString()}`,
            );
          } catch {
            // Submission remains authoritative and will return the actionable domain error.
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

  function addProduct(product: ProductView) {
    setCart((current) => {
      const found = current.find((line) => line.product.id === product.id);
      if (found) {
        return current.map((line) =>
          line.product.id === product.id
            ? { ...line, quantity: String((parseLocalizedDecimal(line.quantity) ?? 0) + 1) }
            : line,
        );
      }
      return [...current, { product, quantity: '1', unitPrice: '', discount: '', packageId: '' }];
    });
    setSelectedId(product.id);
    setQuery('');
  }

  function chooseMatch(offset: number) {
    if (!matches.length) return;
    const current = Math.max(
      0,
      matches.findIndex((product) => product.id === (selectedId ?? matches[0]?.id)),
    );
    const next = matches[(current + offset + matches.length) % matches.length];
    if (next) setSelectedId(next.id);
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
        quoteError instanceof ApiError
          ? quoteError.message
          : 'Não foi possível montar o orçamento.',
      );
    } finally {
      setSaving(false);
    }
  }

  function openCheckout() {
    if (!cart.length) return;
    if (!openSession) {
      setFailure('Abra o caixa antes de fechar a venda.');
      return;
    }
    setFailure(null);
    if (money(cash) + money(pix) + money(card) === 0) {
      setCash(
        new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(
          total,
        ),
      );
    }
    setCheckoutOpen(true);
  }

  async function sell() {
    if (!openSession) {
      setFailure('Abra o caixa antes de fechar a venda.');
      return;
    }
    if (!cart.length || !warehouse) return;
    if (sessionWarehouseId && warehouse !== sessionWarehouseId) {
      setFailure('O depósito da venda precisa ser o mesmo do caixa aberto.');
      return;
    }
    setSaving(true);
    setFailure(null);
    setMessage(null);
    try {
      const tenders = [
        { method: 'CASH' as const, amount: money(cash) },
        { method: 'PIX' as const, amount: money(pix) },
        { method: 'CARD' as const, amount: money(card) },
      ].filter((tender) => tender.amount > 0);
      const created = await apiFetch<{ id: string; number?: string }>('sales/orders', {
        method: 'POST',
        body: JSON.stringify({
          warehouseId: warehouse,
          customerId: customerId || undefined,
          channel: 'COUNTER',
          paymentMode,
          idempotencyKey: crypto.randomUUID(),
          ...(percent(orderDiscount) > 0
            ? { discountPercent: roundPercent(percent(orderDiscount)) }
            : {}),
          items: pricedCart.map((line) => saleLine(line, discountOverride.allowed)),
        }),
      });
      const confirmed = await apiFetch<{ number?: string; changeAmount?: number | string }>(
        `sales/orders/${created.id}/confirm`,
        {
          method: 'POST',
          body: JSON.stringify({
            sessionId: openSession.id,
            tenders,
          }),
        },
      );
      setCart([]);
      setSelectedId(null);
      setCash('');
      setPix('');
      setCard('');
      setOrderDiscount('');
      setCheckoutOpen(false);
      setLastSaleId(created.id);
      setMessage(
        `Venda ${confirmed.number ?? created.number ?? ''} confirmada. Troco ${formatCurrency(Number(confirmed.changeAmount ?? 0))}.`,
      );
    } catch (sellError) {
      setFailure(sellError instanceof ApiError ? sellError.message : 'Não foi possível vender.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="PDV"
        description="Balcão. Preço, estoque e crédito seguem as regras da loja."
      />
      {loading ? <LoadingState label="Carregando balcão..." /> : null}
      {error ? <ErrorState message={error} onRetry={reload} /> : null}
      {failure ? <InlineAlert tone="danger">{failure}</InlineAlert> : null}
      {message ? <InlineAlert tone="success">{message}</InlineAlert> : null}
      {lastSaleId && issueFiscal.allowed ? (
        <section className="rounded-xl border border-border bg-surface p-4">
          <p className="text-sm font-medium">Emitir a nota desta venda</p>
          <p className="mt-1 text-sm text-muted">
            O Fiscal abre com este pedido. Lá dá para ver o espelho e validar antes de emitir.
            NFC-e é o cupom de quem acabou de comprar. NF-e é a nota quando a venda tem cliente.
          </p>
          <div className="mt-3">
            <IssueSaleNote salesOrderId={lastSaleId} fiscalHref={`/fiscal?pedido=${lastSaleId}`} />
          </div>
        </section>
      ) : null}
      {data && !openSession ? (
        <p className="text-sm text-muted">
          Nenhum caixa aberto. Abra um turno em Caixa antes de fechar a venda.
        </p>
      ) : null}
      {data ? (
        <div className="surface-enter grid gap-4 xl:grid-cols-[minmax(0,1.6fr)_22rem]">
          <section className="space-y-4 rounded-xl border border-border bg-surface p-4">
            <Field
              id="pdv-search"
              label="Buscar produto"
              hint="Palavras em qualquer ordem. Enter adiciona o destacado."
              info="Digite nome, marca, código ou código de barras. As setas mudam o produto destacado e Enter coloca no carrinho. O leitor de código também entra aqui."
            >
              <Input
                id="pdv-search"
                value={query}
                autoFocus
                placeholder="Ex.: coca 2l, arroz 5kg ou código"
                onKeyDown={(event) => {
                  if (event.key === 'ArrowDown') {
                    event.preventDefault();
                    chooseMatch(1);
                  }
                  if (event.key === 'ArrowUp') {
                    event.preventDefault();
                    chooseMatch(-1);
                  }
                  if (event.key === 'Enter') {
                    const chosen =
                      matches.find((product) => product.id === selectedId) ?? matches[0];
                    if (chosen) {
                      event.preventDefault();
                      addProduct(chosen);
                    }
                  }
                }}
                onChange={(event) => {
                  const value = event.target.value;
                  setQuery(value);
                  const exact = data?.products.find(
                    (product) => product.barcode === value.trim() || product.sku === value.trim(),
                  );
                  if (exact) addProduct(exact);
                }}
              />
              <div className="mt-2">
                <CodeCapture
                  onCode={(code) => {
                    setQuery(code);
                    const exact = findProductByCode(data?.products ?? [], code);
                    if (exact) addProduct(exact);
                  }}
                />
              </div>
            </Field>
            {query.trim() && matches.length === 0 ? (
              <p className="text-sm text-muted">Nenhum produto com essas palavras.</p>
            ) : null}
            <ul className="space-y-1">
              {matches.map((product) => (
                <li key={product.id}>
                  <button
                    type="button"
                    className={cn(
                      'flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm hover:bg-surface-subtle',
                      product.id === (selectedId ?? matches[0]?.id) && 'bg-surface-subtle',
                    )}
                    onMouseEnter={() => setSelectedId(product.id)}
                    onClick={() => addProduct(product)}
                  >
                    <span>
                      <span className="block font-medium">{product.name}</span>
                      <span className="block text-xs text-muted">
                        {[
                          product.brand,
                          product.sku,
                          addressOf(product, warehouse, data?.stock ?? [], data?.locations ?? []),
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </span>
                    <span>{formatCurrency(product.price ?? 0)}</span>
                  </button>
                </li>
              ))}
            </ul>
            <div className="border-t pt-3">
              <h2 className="text-sm font-semibold">Carrinho</h2>
              {cart.length > 0 ? (
                <div className="mt-2 hidden text-xs text-muted lg:grid lg:grid-cols-[minmax(0,1fr)_12.5rem_5.5rem_5.5rem_7rem_6.5rem_auto] lg:gap-2 lg:px-2">
                  <span>Produto</span>
                  <span>Embalagem</span>
                  <span>Qtd.</span>
                  <span>Desc. %</span>
                  <span>Preço</span>
                  <span className="text-right">Total</span>
                  <span />
                </div>
              ) : null}
              {cart.length === 0 ? (
                <p className="mt-2 text-sm text-muted">Nenhum item. Busque e pressione Enter.</p>
              ) : (
                <ul className="divide-y">
                  {pricedCart.map((line) => {
                    const notice = data
                      ? stockNotice(line.product, warehouse, data.stock)
                      : null;
                    return (
                    <li
                      key={line.product.id}
                      className={cn(
                        'grid cursor-pointer items-center gap-2 rounded-lg px-2 py-2 text-sm lg:grid-cols-[minmax(0,1fr)_12.5rem_5.5rem_5.5rem_7rem_6.5rem_auto]',
                        line.product.id === selectedId && 'bg-surface-subtle',
                      )}
                      onClick={() => {
                        setSelectedId(line.product.id);
                        setQuery('');
                      }}
                    >
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{line.product.name}</span>
                        {notice ? (
                          <span className="block text-xs font-medium text-danger">{notice}</span>
                        ) : null}
                        <LineProfit resolved={resolvedPrices[line.product.id]} />
                      </span>
                      <Select
                        aria-label={`Embalagem de ${line.product.name}`}
                        value={line.packageId}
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
                      <Input
                        className="w-full"
                        inputMode="decimal"
                        aria-label={`Quantidade de ${line.product.name}`}
                        value={line.quantity}
                        onChange={(event) => {
                          setCart((current) =>
                            current.map((item) =>
                              item.product.id === line.product.id
                                ? { ...item, quantity: event.target.value }
                                : item,
                            ),
                          );
                        }}
                      />
                      <div>
                        <Input
                          className="w-full"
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
                                item.product.id === line.product.id
                                  ? { ...item, discount: capped }
                                  : item,
                              ),
                            );
                          }}
                        />
                      </div>
                      <Input
                        className="w-full"
                        inputMode="decimal"
                        aria-label={`Preço de ${line.product.name}`}
                        placeholder={formatNumber(line.quote.listPrice)}
                        value={line.unitPrice}
                        onChange={(event) => {
                          const next = event.target.value;
                          setCart((current) =>
                            current.map((item) =>
                              item.product.id === line.product.id
                                ? { ...item, unitPrice: next }
                                : item,
                            ),
                          );
                        }}
                      />
                      <span className="text-right tabular-nums">
                        {formatCurrency(line.lineTotal)}
                      </span>
                      <Button
                        variant="ghost"
                        onClick={() =>
                          setCart((current) =>
                            current.filter((item) => item.product.id !== line.product.id),
                          )
                        }
                      >
                        Tirar
                      </Button>
                    </li>
                    );
                  })}
                </ul>
              )}
            </div>
            <div className="grid gap-3 border-t pt-3 sm:grid-cols-2">
              <Field
                id="pdv-warehouse"
                label="Depósito"
                hint={sessionWarehouseId ? 'Depósito do caixa aberto.' : undefined}
                info="De onde sai o estoque desta venda. Com o caixa aberto, o depósito fica travado no terminal daquele turno."
              >
                <Select
                  id="pdv-warehouse"
                  value={warehouse}
                  disabled={Boolean(sessionWarehouseId)}
                  onChange={(event) => setWarehouseId(event.target.value)}
                >
                  {(data?.warehouses ?? []).map((item: WarehouseView) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field
                id="pdv-customer"
                label="Cliente"
                info="Consumidor é a venda sem cadastro. Escolha o cliente quando a venda for a prazo ou quando a nota precisar do nome dele."
              >
                <Select
                  id="pdv-customer"
                  value={customerId}
                  onChange={(event) => setCustomerId(event.target.value)}
                >
                  <option value="">Consumidor</option>
                  {(data?.customers ?? []).map((customer: CustomerView) => (
                    <option key={customer.id} value={customer.id}>
                      {customer.name}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="w-full max-w-xs">
                <Field
                  id="pdv-order-discount"
                  label="Desconto da venda (%)"
                  hint={
                    discountOverride.allowed
                      ? 'Sua função pode passar do teto de desconto do item.'
                      : 'Cada item para no próprio teto.'
                  }
                  info="Percentual aplicado na venda. Cada item ainda respeita o teto da função, salvo quando essa função pode passar do teto. O preço que vale é o que a loja confirma."
                >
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
              <div>
                {subtotal > total ? (
                  <p className="text-xs text-muted">Tabela {formatCurrency(subtotal)}</p>
                ) : null}
                <p className="text-lg font-semibold">{formatCurrency(total)}</p>
                <CartProfit
                  profits={pricedCart.map((line) => resolvedPrices[line.product.id]?.lineProfit)}
                />
                <p className="text-xs text-muted">
                  {pricedCart.some((line) => resolvedPrices[line.product.id]?.limited)
                    ? 'O desconto foi limitado ao permitido para esta função.'
                    : 'O preço final é o desta venda.'}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="secondary" onClick={() => void reload()}>
                  Atualizar
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={!cart.length || saving}
                  onClick={() => void printQuote()}
                >
                  Orçamento
                </Button>
                {lastSaleId ? (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() =>
                      window.open(
                        `/imprimir/venda/${lastSaleId}?kind=RECEIPT`,
                        '_blank',
                        'noopener',
                      )
                    }
                  >
                    Cupom
                  </Button>
                ) : null}
                <Button type="button" disabled={!cart.length} onClick={openCheckout}>
                  Fechar venda
                </Button>
              </div>
            </div>
          </section>
          <aside className="rounded-xl border border-border bg-surface p-4">
            <h2 className="text-sm font-semibold">Dados do produto</h2>
            {preview && data ? (
              <ProductFacts
                product={preview}
                price={resolvedPrices[preview.id]?.unitPrice ?? preview.price ?? 0}
                address={addressOf(preview, warehouse, data.stock, data.locations)}
                available={availableOf(preview, warehouse, data.stock)}
                notice={stockNotice(preview, warehouse, data.stock)}
                supplier={supplierByProduct.get(preview.id) ?? null}
              />
            ) : (
              <p className="mt-3 text-sm text-muted">
                Busque um produto para ver marca, endereço, fornecedor e saldo deste depósito.
              </p>
            )}
          </aside>
        </div>
      ) : null}
      <Modal
        open={checkoutOpen}
        title="Fechar venda"
        description="Receba agora ou deixe o restante a prazo. O preço final é o desta venda."
        onClose={() => setCheckoutOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setCheckoutOpen(false)} disabled={saving}>
              Voltar
            </Button>
            <Button disabled={saving || !openSession} onClick={() => void sell()}>
              {saving ? 'Confirmando...' : 'Receber e confirmar'}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {failure ? <InlineAlert tone="danger">{failure}</InlineAlert> : null}
          <p className="text-lg font-semibold">{formatCurrency(total)}</p>
          <Field
            id="pdv-mode"
            label="Condição"
            info="À vista exige receber o total agora. A prazo deixa o que não foi pago no contas a receber do cliente escolhido. Sem cliente, a venda a prazo não segue."
          >
            <Select
              id="pdv-mode"
              value={paymentMode}
              onChange={(event) => {
                const next = event.target.value === 'CREDIT' ? 'CREDIT' : 'CASH';
                setPaymentMode(next);
                if (next === 'CASH' && money(cash) + money(pix) + money(card) === 0) {
                  setCash(
                    new Intl.NumberFormat('pt-BR', {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    }).format(total),
                  );
                }
              }}
            >
              <option value="CASH">À vista</option>
              <option value="CREDIT">A prazo</option>
            </Select>
          </Field>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field
              id="pdv-cash"
              label="Dinheiro"
              info="Notas e moedas. O troco sai só daqui. Esse valor entra no caixa aberto."
            >
              <Input
                id="pdv-cash"
                inputMode="decimal"
                value={cash}
                onChange={(event) => setCash(event.target.value)}
              />
            </Field>
            <Field id="pdv-pix" label="PIX" info="Transferência já recebida. Não gera troco e não entra na contagem da gaveta.">
              <Input
                id="pdv-pix"
                inputMode="decimal"
                value={pix}
                onChange={(event) => setPix(event.target.value)}
              />
            </Field>
            <Field id="pdv-card" label="Cartão" info="Débito ou crédito já aprovado na maquininha. Não gera troco e não entra na contagem da gaveta.">
              <Input
                id="pdv-card"
                inputMode="decimal"
                value={card}
                onChange={(event) => setCard(event.target.value)}
              />
            </Field>
          </div>
          <p className="text-xs text-muted">
            {paymentMode === 'CREDIT'
              ? 'O valor que não entrar em dinheiro, PIX ou cartão fica no contas a receber do cliente.'
              : 'À vista, a soma recebida precisa cobrir o total. O troco sai só do dinheiro.'}
          </p>
        </div>
      </Modal>
    </div>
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

function money(value: string): number {
  const parsed = parseLocalizedDecimal(value);
  return parsed != null && parsed > 0 ? parsed : 0;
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

function availableOf(product: ProductView, warehouseId: string, stock: StockView[]): number | null {
  if (!product.trackStock) return null;
  const balance = stock.find(
    (item) => item.productId === product.id && item.warehouseId === warehouseId,
  );
  return balance?.availableQuantity ?? 0;
}
