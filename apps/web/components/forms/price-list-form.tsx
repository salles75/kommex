'use client';

import { IconDeviceFloppy, IconPlus, IconTrash } from '@tabler/icons-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useMemo, useState } from 'react';

import { FormActions, FormAside, FormSection } from '@/components/forms/form-layout';
import { Button } from '@/components/ui/button';
import { DateInput } from '@/components/ui/date-input';
import { Field, Input, Select } from '@/components/ui/fields';
import { InlineAlert } from '@/components/ui/feedback';
import { usePermission } from '@/lib/access';
import { apiFetch } from '@/lib/api';
import type { CreatePriceListRequest, UpdatePriceListRequest } from '@/lib/contract-types';
import { optionalNumber, parseLocalizedDecimal } from '@/lib/form-utils';
import { readCalendarDate } from '@/lib/format';
import { searchProducts } from '@/lib/product-search';
import type { PriceListKind, PriceListView, ProductView } from '@/lib/types';
import { useResource } from '@/lib/use-resource';
import { describeFailure } from '@/lib/failure';

export function PriceListForm({
  priceList,
  products,
}: {
  priceList?: PriceListView;
  products: ProductView[];
}): React.ReactNode {
  const router = useRouter();
  const pricing = usePermission('pricing.write');
  const pricingLocked = pricing.ready && !pricing.allowed;
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [prices, setPrices] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      (priceList?.items ?? []).map((item) => [item.productId, String(item.price)]),
    ),
  );
  const breaksLoader = useCallback(
    async (): Promise<PriceBreak[]> =>
      priceList ? apiFetch<PriceBreak[]>(`pricing/lists/${priceList.id}/breaks`) : [],
    [priceList],
  );
  const { data: breaks, reload: reloadBreaks } = useResource(
    breaksLoader,
    `pricing/lists/${priceList?.id ?? 'new'}/breaks`,
  );
  const [breakProductId, setBreakProductId] = useState('');
  const [breakQuantity, setBreakQuantity] = useState('');
  const [breakPrice, setBreakPrice] = useState('');

  const visibleProducts = useMemo(() => searchProducts(products, search), [products, search]);

  async function createBreak() {
    if (!priceList) return;
    const minQuantity = parseLocalizedDecimal(breakQuantity);
    const price = parseLocalizedDecimal(breakPrice);
    if (minQuantity == null || minQuantity <= 0 || price == null || price < 0) {
      setError('Informe quantidade mínima e preço válidos para a faixa.');
      return;
    }
    setError(null);
    try {
      await apiFetch(`pricing/lists/${encodeURIComponent(priceList.id)}/breaks`, {
        method: 'POST',
        body: JSON.stringify({
          productId: breakProductId,
          minQuantity,
          price,
        }),
      });
      setBreakProductId('');
      setBreakQuantity('');
      setBreakPrice('');
      reloadBreaks();
    } catch (caught) {
      setError(describeFailure(caught, 'Não foi possível criar a faixa.'));
    }
  }

  async function removeBreak(breakId: string) {
    if (!priceList) return;
    setError(null);
    try {
      await apiFetch(
        `pricing/lists/${encodeURIComponent(priceList.id)}/breaks/${encodeURIComponent(breakId)}`,
        { method: 'DELETE' },
      );
      reloadBreaks();
    } catch (caught) {
      setError(describeFailure(caught, 'Não foi possível remover a faixa.'));
    }
  }

  async function applyMarkup() {
    if (!priceList) return;
    const markup = optionalNumber(
      (document.getElementById('price-list-markup') as HTMLInputElement | null)?.value ?? null,
    );
    setSubmitting(true);
    setError(null);
    try {
      const updated = (await apiFetch(
        `pricing/lists/${encodeURIComponent(priceList.id)}/apply-markup`,
        {
          method: 'POST',
          body: JSON.stringify(markup === undefined ? {} : { markupPercent: markup }),
        },
      )) as PriceListView & { items?: PriceListView['items'] };
      setPrices(
        Object.fromEntries(
          (updated.items ?? []).map((item) => [item.productId, String(item.price)]),
        ),
      );
    } catch (caught) {
      setError(describeFailure(caught, 'Não foi possível aplicar o markup.'));
    } finally {
      setSubmitting(false);
    }
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pricingLocked) {
      setError('Sua função não pode criar nem alterar tabelas de preço.');
      return;
    }
    setSubmitting(true);
    setError(null);
    const form = new FormData(event.currentTarget);
    let items: Array<{ productId: string; price: number }>;
    try {
      items = Object.entries(prices)
        .filter(([, value]) => value.trim() !== '')
        .map(([productId, value]) => {
          const price = parseLocalizedDecimal(value);
          if (price == null || price < 0) throw new Error('Há um preço de produto inválido.');
          return { productId, price };
        });
    } catch (caught) {
      setError(describeFailure(caught, 'Há um preço inválido.'));
      setSubmitting(false);
      return;
    }
    const validFrom = readCalendarDate(form, 'validFrom');
    const validTo = readCalendarDate(form, 'validTo');
    if (validFrom.error || validTo.error) {
      setError(validFrom.error ?? validTo.error);
      setSubmitting(false);
      return;
    }
    const input: CreatePriceListRequest | UpdatePriceListRequest = {
      code: String(form.get('code') ?? '').trim() || undefined,
      name: String(form.get('name') ?? '').trim(),
      kind: String(form.get('kind') ?? 'RETAIL') as PriceListKind,
      validFrom: validFrom.value,
      validTo: validTo.value,
      isDefault: form.get('isDefault') === 'on',
      maxDiscountPercent: optionalNumber(form.get('maxDiscountPercent')) ?? null,
      markupPercent: optionalNumber(form.get('markupPercent')) ?? null,
      status: String(form.get('status') ?? 'ACTIVE') as 'ACTIVE' | 'INACTIVE',
      items,
    };

    try {
      if (priceList) {
        await apiFetch(`pricing/lists/${encodeURIComponent(priceList.id)}`, {
          method: 'PATCH',
          body: JSON.stringify(input),
        });
        router.push(`/precos/${priceList.id}`);
      } else {
        const created = (await apiFetch('pricing/lists', {
          method: 'POST',
          body: JSON.stringify(input),
        })) as { id: string };
        router.push(`/precos/${created.id}`);
      }
      router.refresh();
    } catch (caught) {
      setError(
        describeFailure(caught, 'Não foi possível salvar a lista de preço.',)
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-6 pb-20 xl:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="space-y-6">
        {error ? <InlineAlert>{error}</InlineAlert> : null}
        <FormSection
          id="identificacao"
          disabled={pricingLocked}
          title="Identificação"
          description="A lista vale para a organização atual e pode ser atribuída a clientes."
        >
          <Field id="price-list-name" label="Nome" required>
            <Input id="price-list-name" name="name" required defaultValue={priceList?.name ?? ''} />
          </Field>
          <Field id="price-list-code" label="Código">
            <Input id="price-list-code" name="code" defaultValue={priceList?.code ?? ''} />
          </Field>
          <Field id="price-list-kind" label="Tipo" required>
            <Select id="price-list-kind" name="kind" defaultValue={priceList?.kind ?? 'RETAIL'}>
              <option value="RETAIL">Varejo</option>
              <option value="WHOLESALE">Atacado</option>
              <option value="PROMOTIONAL">Promocional</option>
            </Select>
          </Field>
          <Field id="price-list-status" label="Situação" required>
            <Select
              id="price-list-status"
              name="status"
              defaultValue={priceList?.status ?? 'ACTIVE'}
            >
              <option value="ACTIVE">Ativa</option>
              <option value="INACTIVE">Inativa</option>
            </Select>
          </Field>
          <Field
            id="price-list-max-discount"
            label="Desconto máximo (%)"
            hint="Vazio = sem desconto extra para vendedores."
          >
            <Input
              id="price-list-max-discount"
              name="maxDiscountPercent"
              type="number"
              min="0"
              max="100"
              step="0.01"
              defaultValue={priceList?.maxDiscountPercent ?? ''}
            />
          </Field>
          <Field
            id="price-list-markup"
            label="Markup da lista (%)"
            hint="Quando preenchida, a venda usa este percentual sobre o custo do produto. Sem custo, vale o preço de venda do cadastro."
          >
            <Input
              id="price-list-markup"
              name="markupPercent"
              type="number"
              min="0"
              max="9999.99"
              step="0.01"
              defaultValue={priceList?.markupPercent ?? ''}
            />
          </Field>
          {priceList ? (
            <div className="sm:col-span-2">
              <Button
                type="button"
                variant="secondary"
                disabled={submitting}
                onClick={() => void applyMarkup()}
              >
                Aplicar markup nos itens
              </Button>
            </div>
          ) : null}
          <Field id="price-list-from" label="Vigência inicial">
            <DateInput id="price-list-from" name="validFrom" defaultValue={priceList?.validFrom ?? ''} />
          </Field>
          <Field id="price-list-to" label="Vigência final">
            <DateInput id="price-list-to" name="validTo" defaultValue={priceList?.validTo ?? ''} />
          </Field>
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <input
              type="checkbox"
              name="isDefault"
              defaultChecked={priceList?.isDefault}
              className="size-4 rounded border-border"
            />
            Definir como lista padrão da organização
          </label>
        </FormSection>

        <FormSection
          id="itens"
          disabled={pricingLocked}
          title="Preços por produto"
          description="Informe apenas os produtos desta lista. Os demais continuam usando o preço do cadastro."
        >
          <div className="sm:col-span-2">
            <Field id="price-search" label="Buscar produto">
              <Input
                id="price-search"
                type="search"
                placeholder="Nome ou SKU"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </Field>
            <div className="mt-4 divide-y rounded-lg border">
              {visibleProducts.length ? (
                visibleProducts.map((product) => (
                  <div
                    key={product.id}
                    className="grid gap-3 p-4 sm:grid-cols-[minmax(0,1fr)_10rem] sm:items-center"
                  >
                    <div>
                      <p className="font-medium">{product.name}</p>
                      <p className="text-xs text-muted">
                        {product.sku ?? 'SKU não informado'} · cadastro {product.price ?? 0}
                      </p>
                    </div>
                    <Input
                      aria-label={`Preço de ${product.name}`}
                      type="number"
                      min="0"
                      step="0.01"
                      inputMode="decimal"
                      placeholder="Preço da lista"
                      value={prices[product.id] ?? ''}
                      onChange={(event) =>
                        setPrices((current) => ({ ...current, [product.id]: event.target.value }))
                      }
                    />
                  </div>
                ))
              ) : (
                <p className="p-4 text-sm text-muted">Nenhum produto ativo encontrado.</p>
              )}
            </div>
          </div>
        </FormSection>

        <FormSection
          id="faixas"
          disabled={pricingLocked}
          title="Preço por quantidade"
          description={
            priceList
              ? 'A venda usa a faixa de maior quantidade atingida pelo item.'
              : 'Crie a lista primeiro. Depois, adicione preços por quantidade na edição.'
          }
        >
          {priceList ? (
            <div className="space-y-4 sm:col-span-2">
              {breaks?.length ? (
                <div className="divide-y rounded-xl border">
                  {breaks.map((item) => {
                    const productName =
                      products.find((product) => product.id === item.productId)?.name ?? 'Produto';
                    return (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-3 p-3 text-sm"
                      >
                        <span>
                          <strong>{productName}</strong>
                          <span className="ml-2 text-muted">
                            a partir de {Number(item.minQuantity)} · R${' '}
                            {Number(item.price).toFixed(2)}
                          </span>
                        </span>
                        <Button
                          type="button"
                          variant="ghost"
                          className="size-10 px-0 text-danger"
                          aria-label={`Remover faixa de ${productName}`}
                          onClick={() => void removeBreak(item.id)}
                        >
                          <IconTrash className="size-4" />
                        </Button>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-sm text-muted">Nenhuma faixa cadastrada.</p>
              )}
              <div className="grid items-end gap-4 lg:grid-cols-[minmax(0,1fr)_9rem_10rem_auto]">
                <Field id="break-product" label="Produto">
                  <Select
                    id="break-product"
                    value={breakProductId}
                    onChange={(event) => setBreakProductId(event.target.value)}
                  >
                    <option value="">Selecione</option>
                    {products.map((product) => (
                      <option key={product.id} value={product.id}>
                        {product.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field id="break-quantity" label="A partir de">
                  <Input
                    id="break-quantity"
                    type="number"
                    min="0.001"
                    step="0.001"
                    value={breakQuantity}
                    onChange={(event) => setBreakQuantity(event.target.value)}
                  />
                </Field>
                <Field id="break-price" label="Preço unitário">
                  <Input
                    id="break-price"
                    type="number"
                    min="0"
                    step="0.01"
                    value={breakPrice}
                    onChange={(event) => setBreakPrice(event.target.value)}
                  />
                </Field>
                <Button
                  type="button"
                  disabled={
                    !breakProductId ||
                    !breakQuantity.trim() ||
                    !breakPrice.trim() ||
                    !((parseLocalizedDecimal(breakQuantity) ?? 0) > 0) ||
                    (parseLocalizedDecimal(breakPrice) ?? -1) < 0
                  }
                  onClick={() => void createBreak()}
                >
                  <IconPlus className="size-4" />
                  Adicionar
                </Button>
              </div>
            </div>
          ) : (
            <p className="text-sm text-muted sm:col-span-2">
              Salve a lista e volte em editar para cadastrar as faixas.
            </p>
          )}
        </FormSection>
      </div>

      <FormAside title="Como a lista é aplicada">
        <p>
          Com markup preenchido, o PDV calcula o preço na hora: custo vezes 1 mais o percentual. Sem
          custo, a base é o preço de venda. A lista precisa ser a padrão, a do cliente, ou a mais
          recente quando nenhuma é padrão.
        </p>
        <p>
          {pricingLocked
            ? 'Sua função não inclui criar nem alterar tabelas de preço.'
            : 'Quem tem a permissão de tabelas de preço pode criar e alterar esta lista.'}
        </p>
      </FormAside>
      <FormActions>
        <Button variant="secondary" asChild>
          <Link href={priceList ? `/precos/${priceList.id}` : '/precos'}>Cancelar</Link>
        </Button>
        <Button type="submit" disabled={submitting || pricingLocked}>
          <IconDeviceFloppy className="size-4" />
          {submitting ? 'Salvando...' : priceList ? 'Salvar lista' : 'Criar lista'}
        </Button>
      </FormActions>
    </form>
  );
}

interface PriceBreak {
  id: string;
  productId: string;
  minQuantity: string | number;
  price: string | number;
}
