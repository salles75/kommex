'use client';

import { IconDeviceFloppy, IconPlus, IconTrash } from '@tabler/icons-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';

import { CodeCapture } from '@/components/catalog/code-capture';
import { FormActions, FormAside, FormSection, SectionIndex } from '@/components/forms/form-layout';
import { Button } from '@/components/ui/button';
import { InlineAlert } from '@/components/ui/feedback';
import { Field, FieldHelp, Input, Select, Textarea } from '@/components/ui/fields';
import { omitLockedFields, usePermission } from '@/lib/access';
import { apiFetch, normalizeLocations } from '@/lib/api';
import {
  optionalNumber,
  optionalText,
  parseLocalizedDecimal,
  type ProductPayload,
} from '@/lib/form-utils';
import { formatCurrency, formatNumber } from '@/lib/format';
import { productSectionSignals, type ProductDraft } from '@/lib/product-readiness';
import type { ProductView } from '@/lib/types';
import { useResource } from '@/lib/use-resource';

const units: Array<[NonNullable<ProductPayload['unit']>, string]> = [
  ['UN', 'Unidade'],
  ['PC', 'Peça'],
  ['CX', 'Caixa'],
  ['KG', 'Quilo'],
  ['G', 'Grama'],
  ['L', 'Litro'],
  ['ML', 'Mililitro'],
  ['M', 'Metro'],
  ['M2', 'Metro quadrado'],
  ['M3', 'Metro cúbico'],
];

function salePreviewQuery(draft: ProductDraft, minimumPrice: string): string {
  const decimal = /^\d+([.,]\d{1,4})?$/;
  const params = new URLSearchParams();
  if (decimal.test(draft.costPrice.trim())) params.set('cost', draft.costPrice.trim());
  if (decimal.test(draft.markupPercent.trim())) params.set('markupPercent', draft.markupPercent.trim());
  if (decimal.test(draft.price.trim())) params.set('price', draft.price.trim());
  if (decimal.test(minimumPrice.trim())) params.set('minimumPrice', minimumPrice.trim());
  if (!params.has('cost') && !params.has('price')) return '';
  return params.toString();
}

export function ProductForm({
  product,
  copying = false,
}: {
  product?: ProductView;
  copying?: boolean;
}): React.ReactNode {
  const editing = Boolean(product) && !copying;
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [draft, setDraft] = useState<ProductDraft>({
    name: copying && product ? `${product.name} (cópia)` : (product?.name ?? ''),
    kind: product?.kind ?? 'PRODUCT',
    barcode: copying ? '' : (product?.barcode ?? ''),
    price: product?.price == null ? '' : String(product.price),
    costPrice: product?.costPrice == null ? '' : String(product.costPrice),
    markupPercent: product?.markupPercent == null ? '' : String(product.markupPercent),
    ncm: product?.ncm ?? '',
    trackStock: product?.kind === 'SERVICE' ? false : (product?.trackStock ?? true),
    grossWeight: product?.grossWeight == null ? '' : String(product.grossWeight),
    netWeight: product?.netWeight == null ? '' : String(product.netWeight),
  });
  const catalog = usePermission('catalog.privileged_fields');
  const catalogLocked = catalog.ready && !catalog.allowed;
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [minimumStockMode, setMinimumStockMode] = useState<'AUTOMATIC' | 'MANUAL'>(
    product?.minimumStockMode ?? 'AUTOMATIC',
  );
  const locationsLoader = useCallback(
    async () => normalizeLocations(await apiFetch('inventory/locations')),
    [],
  );
  const { data: locations } = useResource(locationsLoader, 'inventory/locations');
  const packagesLoader = useCallback(
    async (): Promise<ProductPackage[]> =>
      editing
        ? apiFetch<ProductPackage[]>(`product-packages?productId=${encodeURIComponent(product!.id)}`)
        : [],
    [editing, product],
  );
  const { data: packages, reload: reloadPackages } = useResource(
    packagesLoader,
    `product-packages?productId=${editing ? product!.id : 'new'}`,
  );
  const [packageName, setPackageName] = useState('');
  const [packageFactor, setPackageFactor] = useState('');
  const [packageBarcode, setPackageBarcode] = useState('');
  const [packageError, setPackageError] = useState<string | null>(null);
  const [minimumPrice, setMinimumPrice] = useState(
    product?.minimumPrice == null ? '' : String(product.minimumPrice),
  );
  const [previewState, setPreviewState] = useState<{ key: string; value: SalePreview | null } | null>(
    null,
  );

  async function createPackage() {
    if (!editing || !product) return;
    const factor = parseLocalizedDecimal(packageFactor);
    if (!packageName.trim() || factor == null || factor <= 0) {
      setPackageError('Informe um nome e um fator de conversão válido.');
      return;
    }
    setPackageError(null);
    try {
      await apiFetch('product-packages', {
        method: 'POST',
        body: JSON.stringify({
          productId: product.id,
          name: packageName.trim(),
          factor,
          ...(packageBarcode.trim() ? { barcode: packageBarcode.trim() } : {}),
        }),
      });
      setPackageName('');
      setPackageFactor('');
      setPackageBarcode('');
      reloadPackages();
    } catch (caught) {
      setPackageError(
        caught instanceof Error ? caught.message : 'Não foi possível criar a embalagem.',
      );
    }
  }

  async function removePackage(packageId: string) {
    setPackageError(null);
    try {
      await apiFetch(`product-packages/${encodeURIComponent(packageId)}`, { method: 'DELETE' });
      reloadPackages();
    } catch (caught) {
      setPackageError(
        caught instanceof Error ? caught.message : 'Não foi possível remover a embalagem.',
      );
    }
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get('name') ?? '').trim();
    const sku = String(form.get('sku') ?? '').trim();
    const price = optionalNumber(form.get('price'));
    const nextErrors: Record<string, string> = {};
    if (name.length < 2) nextErrors.name = 'Informe ao menos 2 caracteres.';
    if (price === undefined || price < 0) nextErrors.price = 'Informe um preço válido.';
    if (Object.keys(nextErrors).length) {
      setFieldErrors(nextErrors);
      setError('Revise os campos destacados antes de salvar.');
      return;
    }

    const status = String(form.get('status') ?? 'ACTIVE') as NonNullable<ProductPayload['status']>;
    const input: ProductPayload = {
      kind: String(form.get('kind') ?? 'PRODUCT') as NonNullable<ProductPayload['kind']>,
      sku: sku || undefined,
      barcode: optionalText(form.get('barcode')),
      name,
      description: optionalText(form.get('description')),
      category: optionalText(form.get('category')),
      brand: optionalText(form.get('brand')),
      unit: String(form.get('unit') ?? 'UN') as NonNullable<ProductPayload['unit']>,
      costPrice: optionalNumber(form.get('costPrice')),
      price: price!,
      minimumPrice: optionalNumber(form.get('minimumPrice')),
      maxDiscountPercent: optionalNumber(form.get('maxDiscountPercent')),
      markupPercent: optionalNumber(form.get('markupPercent')) ?? null,
      wholesaleMarkupPercent: optionalNumber(form.get('wholesaleMarkupPercent')) ?? null,
      wholesalePrice: optionalNumber(form.get('wholesalePrice')),
      trackStock:
        String(form.get('kind') ?? 'PRODUCT') === 'SERVICE'
          ? false
          : form.get('trackStock') === 'on',
      maximumStock: optionalNumber(form.get('maximumStock')),
      ncm: optionalText(form.get('ncm')),
      cest: optionalText(form.get('cest')),
      originCode: optionalText(form.get('originCode')),
      taxRate: optionalNumber(form.get('taxRate')),
      cfopInternal: optionalText(form.get('cfopInternal')),
      cfopInterstate: optionalText(form.get('cfopInterstate')),
      icmsCst: optionalText(form.get('icmsCst')),
      icmsCsosn: optionalText(form.get('icmsCsosn')),
      pisCst: optionalText(form.get('pisCst')),
      cofinsCst: optionalText(form.get('cofinsCst')),
      icmsRate: optionalNumber(form.get('icmsRate')),
      icmsDestinationRate: optionalNumber(form.get('icmsDestinationRate')),
      pisRate: optionalNumber(form.get('pisRate')),
      cofinsRate: optionalNumber(form.get('cofinsRate')),
      ibsCbsCst: optionalText(form.get('ibsCbsCst')) ?? null,
      cClassTrib: optionalText(form.get('cClassTrib')) ?? null,
      grossWeight: optionalNumber(form.get('grossWeight')),
      netWeight: optionalNumber(form.get('netWeight')),
      dimensionsLength: optionalNumber(form.get('dimensionsLength')),
      dimensionsWidth: optionalNumber(form.get('dimensionsWidth')),
      dimensionsHeight: optionalNumber(form.get('dimensionsHeight')),
      notes: optionalText(form.get('notes')),
      status,
      active: status === 'ACTIVE',
    };
    const chosenMode = form.get('minimumStockMode') === 'MANUAL' ? 'MANUAL' : 'AUTOMATIC';
    if (editing || chosenMode === 'MANUAL') {
      input.minimumStockMode = chosenMode;
      input.minimumStock =
        chosenMode === 'MANUAL' ? optionalNumber(form.get('minimumStock')) : null;
    }
    const coverageDays = optionalNumber(form.get('coverageDays'));
    if (coverageDays !== undefined) input.coverageDays = coverageDays;
    const storageType = optionalText(form.get('storageType')) as ProductPayload['storageType'];
    if (storageType || editing) input.storageType = storageType ?? null;
    const preferredLocationId = optionalText(form.get('preferredLocationId'));
    if (preferredLocationId || editing) input.preferredLocationId = preferredLocationId ?? null;
    const payload = omitLockedFields(input, catalogLocked, [
      'costPrice',
      'minimumPrice',
      'wholesalePrice',
      'maxDiscountPercent',
      'markupPercent',
      'wholesaleMarkupPercent',
      'trackStock',
      'minimumStockMode',
      'coverageDays',
      'minimumStock',
      'maximumStock',
      'storageType',
      'preferredLocationId',
      'ncm',
      'cest',
      'originCode',
      'taxRate',
      'cfopInternal',
      'cfopInterstate',
      'icmsCst',
      'icmsCsosn',
      'pisCst',
      'cofinsCst',
      'icmsRate',
      'icmsDestinationRate',
      'pisRate',
      'cofinsRate',
      'ibsCbsCst',
      'cClassTrib',
      'status',
      'active',
    ]);

    setSubmitting(true);
    setError(null);
    setFieldErrors({});
    try {
      const result = await apiFetch<{ id?: string }>(
        editing ? `products/${encodeURIComponent(product!.id)}` : 'products',
        { method: editing ? 'PATCH' : 'POST', body: JSON.stringify(payload) },
      );
      const id = editing ? product!.id : result?.id;
      router.push(id ? `/produtos/${encodeURIComponent(id)}` : '/produtos');
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Não foi possível salvar o produto.');
    } finally {
      setSubmitting(false);
    }
  }

  function syncDraft() {
    const form = formRef.current;
    if (!form) return;
    const data = new FormData(form);
    setDraft({
      name: String(data.get('name') ?? ''),
      kind: String(data.get('kind') ?? 'PRODUCT'),
      barcode: String(data.get('barcode') ?? ''),
      price: String(data.get('price') ?? ''),
      costPrice: String(data.get('costPrice') ?? ''),
      markupPercent: String(data.get('markupPercent') ?? ''),
      ncm: String(data.get('ncm') ?? ''),
      trackStock:
        String(data.get('kind') ?? 'PRODUCT') === 'SERVICE'
          ? false
          : data.get('trackStock') === 'on',
      grossWeight: String(data.get('grossWeight') ?? ''),
      netWeight: String(data.get('netWeight') ?? ''),
    });
    setMinimumPrice(String(data.get('minimumPrice') ?? ''));
  }

  const previewQuery = salePreviewQuery(draft, minimumPrice);
  const preview = previewState?.key === previewQuery ? previewState.value : null;

  useEffect(() => {
    if (!previewQuery) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void apiFetch<SalePreview>(`pricing/preview?${previewQuery}`)
        .then((next) => {
          if (!cancelled) setPreviewState({ key: previewQuery, value: next });
        })
        .catch(() => {
          if (!cancelled) setPreviewState({ key: previewQuery, value: null });
        });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [previewQuery]);

  const signals = productSectionSignals(draft);
  const pending = signals.filter((item) => item.tone !== 'ready');

  return (
    <form ref={formRef} onSubmit={submit} onInput={syncDraft} noValidate className="pb-20">
      {copying && product ? (
        <div className="mb-5">
          <InlineAlert>
            Cópia de {product.name}. O código interno e o código de barras ficam vazios para este
            item. O saldo do depósito não é copiado. As embalagens podem ser cadastradas depois de
            salvar.
          </InlineAlert>
        </div>
      ) : null}
      {error ? (
        <div className="mb-5">
          <InlineAlert>{error}</InlineAlert>
        </div>
      ) : null}
      <div className="grid gap-6 xl:grid-cols-[12rem_minmax(0,1fr)_20rem]">
        <SectionIndex items={signals} />
        <div className="space-y-6">
          <FormSection
            id="identificacao"
            title="Identificação"
            description="O nome daqui é o que a venda, o caixa e o estoque mostram."
          >
            <div className="sm:col-span-2">
              <Field
                id="product-name"
                label="Nome"
                required
                error={fieldErrors.name}
                hint="Como o cliente e a equipe chamam este item."
                info="É o nome que aparece na venda, no caixa e no estoque. Escreva do jeito que a equipe busca o item, com tamanho ou peso quando isso diferencia um produto do outro."
              >
                <Input
                  id="product-name"
                  name="name"
                  defaultValue={copying && product ? `${product.name} (cópia)` : product?.name}
                  placeholder="Ex.: Arroz tipo 1, 5 kg"
                  required
                />
              </Field>
            </div>
            <Field
              id="product-kind"
              label="O que é"
              required
              hint={
                draft.kind === 'SERVICE'
                  ? 'Serviço não entra no estoque e a venda não baixa quantidade.'
                  : 'Produto físico. A venda e a compra mexem no saldo.'
              }
              info="Produto é peça física: compra e venda mexem no saldo. Serviço registra o valor e não tira quantidade do depósito. Escolha serviço para mão de obra, frete cobrado ou taxa."
            >
              <Select
                id="product-kind"
                name="kind"
                defaultValue={product?.kind ?? 'PRODUCT'}
                onChange={syncDraft}
              >
                <option value="PRODUCT">Produto</option>
                <option value="SERVICE">Serviço</option>
              </Select>
            </Field>
            <Field
              id="product-status"
              label="Situação"
              required
              hint="Fora de venda continua no histórico, mas some dos novos pedidos."
              info="À venda entra em pedido novo, no PDV e na busca. Fora de venda fica no histórico e some das vendas novas. Use fora de venda quando o item parou de ser vendido e o cadastro ainda precisa existir."
            >
              <Select id="product-status" name="status" defaultValue={product?.status ?? 'ACTIVE'} disabled={catalogLocked}>
                <option value="ACTIVE">À venda</option>
                <option value="INACTIVE">Fora de venda</option>
              </Select>
            </Field>
            <Field
              id="product-sku"
              label="Código interno"
              hint="Opcional. Se ficar vazio, o sistema cria um código."
              error={fieldErrors.sku}
              info="Código da loja para achar o item, diferente do código de barras. Pode ser o número que a equipe já usa, como 1001. Se ficar vazio, o sistema cria um código sozinho."
            >
              <Input
                id="product-sku"
                name="sku"
                defaultValue={copying ? '' : (product?.sku ?? product?.code ?? '')}
                placeholder="Ex.: 1001"
              />
            </Field>
            <Field
              id="product-barcode"
              label="Código de barras"
              hint="É este número que o leitor do caixa procura."
              info="Número impresso na embalagem. No PDV, o leitor procura este campo. Deixe vazio se o item não tem código de barras e a equipe busca pelo nome ou pelo código interno."
            >
              <Input
                id="product-barcode"
                name="barcode"
                inputMode="numeric"
                defaultValue={copying ? '' : (product?.barcode ?? '')}
                placeholder="Ex.: 7891000000001"
              />
              <div className="mt-2">
                <CodeCapture
                  label="Ler código"
                  onCode={(code) => {
                    const input = document.getElementById('product-barcode');
                    if (input instanceof HTMLInputElement) input.value = code;
                  }}
                />
              </div>
            </Field>
            <Field
              id="product-unit"
              label="Unidade de venda"
              required
              hint="Como a quantidade aparece no pedido."
              info="Unidade em que a quantidade sai no pedido: unidade, quilo, metro, litro ou outra da lista. A venda, o estoque e a nota usam essa mesma unidade."
            >
              <Select id="product-unit" name="unit" defaultValue={product?.unit ?? 'UN'}>
                {units.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              id="product-category"
              label="Categoria"
              hint="Ajuda a achar o item na lista. Ex.: Mercearia."
              info="Grupo para filtrar a lista e os relatórios. Escreva o departamento da loja, como Mercearia ou Limpeza. Não é a categoria do Mercado Livre nem da Shopee."
            >
              <Input id="product-category" name="category" defaultValue={product?.category ?? ''} />
            </Field>
            <Field
              id="product-brand"
              label="Marca"
              info="Marca do fabricante. Entra na busca do PDV junto com o nome. Deixe vazio quando o item não tem marca."
            >
              <Input id="product-brand" name="brand" defaultValue={product?.brand ?? ''} />
            </Field>
            <div className="sm:col-span-2">
              <Field
                id="product-description"
                label="Descrição"
                hint="Texto extra na consulta e na impressão."
                info="Texto livre para detalhar o item na consulta e na impressão. O nome continua sendo o título. Use a descrição para composição, tamanho ou modo de uso."
              >
                <Textarea
                  id="product-description"
                  name="description"
                  defaultValue={product?.description ?? ''}
                />
              </Field>
            </div>
          </FormSection>

          <FormSection
            id="precos"
            title="Preços"
            description="O pedido usa o preço de venda. A compra recebida troca o custo."
          >
            <div className="grid gap-5 sm:col-span-2 sm:grid-cols-2">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted sm:col-span-2">
                Varejo
              </p>
              <Field
                id="product-cost"
                label="Custo"
                hint="Quanto este item custa para a loja."
                info="Quanto a loja paga por este item. A compra recebida troca este valor pelo custo da nota. Com a margem preenchida, o preço de venda nasce deste custo."
              >
                <Input
                  id="product-cost"
                  name="costPrice"
                  disabled={catalogLocked}
                  type="number"
                  min="0"
                  step="0.01"
                  inputMode="decimal"
                  placeholder="0,00"
                  defaultValue={product?.costPrice ?? ''}
                />
              </Field>
              <Field
                id="product-markup"
                label="Margem de varejo (%)"
                hint="Preenchida junto com o custo, ela passa a valer no lugar do preço digitado."
                info="Percentual em cima do custo para formar o preço de varejo. Preencha junto com o custo para o sistema gravar o preço. Sem margem, vale o preço de venda digitado."
              >
                <Input
                  id="product-markup"
                  name="markupPercent"
                  disabled={catalogLocked}
                  type="number"
                  min="0"
                  max="9999.99"
                  step="0.01"
                  inputMode="decimal"
                  placeholder="Ex.: 50"
                  defaultValue={product?.markupPercent ?? ''}
                />
              </Field>
              <Field
                id="product-price"
                label="Preço de venda"
                required
                error={fieldErrors.price}
                info="Preço que o pedido usa no varejo quando não há margem. É obrigatório. Se custo e margem estiverem preenchidos, ao salvar este número fica de reserva e o preço gravado é o da margem."
              >
                <Input
                  id="product-price"
                  name="price"
                  type="number"
                  min="0"
                  step="0.01"
                  inputMode="decimal"
                  placeholder="0,00"
                  defaultValue={product?.price ?? ''}
                  required
                />
              </Field>
              <Field
                id="product-minimum-price"
                label="Preço mínimo"
                hint="A venda não fica abaixo disso. Se a margem calcular menos, o cadastro não salva."
                info="Piso do item. A venda não fecha abaixo dele, e o cadastro não salva se a margem calcular um preço menor. Deixe vazio se este item não tem piso."
              >
                <Input
                  id="product-minimum-price"
                  name="minimumPrice"
                  disabled={catalogLocked}
                  type="number"
                  min="0"
                  step="0.01"
                  inputMode="decimal"
                  placeholder="0,00"
                  defaultValue={product?.minimumPrice ?? ''}
                />
              </Field>
              <Field
                id="product-max-discount"
                label="Desconto máximo na venda (%)"
                hint="O vendedor não passa deste limite. Vazio significa sem desconto."
                info="Teto de desconto deste item na venda. Vazio significa zero: o vendedor não dá desconto neste produto, salvo uma função que pode passar do teto. Uma lista de preço pode trazer o próprio teto."
              >
                <Input
                  id="product-max-discount"
                  name="maxDiscountPercent"
                  disabled={catalogLocked}
                  type="number"
                  min="0"
                  max="100"
                  step="0.01"
                  inputMode="decimal"
                  placeholder="0"
                  defaultValue={product?.maxDiscountPercent ?? ''}
                />
              </Field>
              <SalePriceNote preview={preview} />
            </div>
            <div className="grid gap-5 border-t border-border pt-5 sm:col-span-2 sm:grid-cols-2">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted sm:col-span-2">
                Atacado
              </p>
              <Field
                id="product-wholesale-markup"
                label="Margem de atacado (%)"
                hint="Com custo preenchido, esta margem grava o preço de atacado."
                info="Percentual em cima do custo para o preço de atacado. Com o custo preenchido, esta margem grava o preço. Sem ela, vale o preço de atacado digitado."
              >
                <Input
                  id="product-wholesale-markup"
                  name="wholesaleMarkupPercent"
                  disabled={catalogLocked}
                  type="number"
                  min="0"
                  max="9999.99"
                  step="0.01"
                  inputMode="decimal"
                  placeholder="Ex.: 30"
                  defaultValue={product?.wholesaleMarkupPercent ?? ''}
                />
              </Field>
              <Field
                id="product-wholesale-price"
                label="Preço de atacado"
                hint="Usado quando a venda sai pela lista de atacado."
                info="Preço usado quando a venda está numa lista de atacado. Deixe vazio se a loja vende este item só no varejo."
              >
                <Input
                  id="product-wholesale-price"
                  name="wholesalePrice"
                  disabled={catalogLocked}
                  type="number"
                  min="0"
                  step="0.01"
                  inputMode="decimal"
                  placeholder="0,00"
                  defaultValue={product?.wholesalePrice ?? ''}
                />
              </Field>
            </div>
          </FormSection>

          <FormSection
            id="estoque"
            title="Estoque"
            disabled={catalogLocked}
            description={
              draft.kind === 'SERVICE'
                ? 'Serviço não entra no estoque.'
                : 'O pedido reserva a quantidade. O alerta de mínimo usa as vendas dos últimos 30 dias, ou um número que você fixar.'
            }
          >
            {draft.kind === 'SERVICE' ? (
              <p className="rounded-xl bg-surface-subtle p-4 text-sm leading-relaxed text-muted sm:col-span-2">
                Este item é um serviço. A venda registra o valor e não tira peça nenhuma do
                depósito.
              </p>
            ) : null}
            {draft.kind === 'SERVICE' ? null : (
              <>
                <label className="flex min-h-11 items-center gap-3 rounded-lg border px-3 text-sm font-medium sm:col-span-2">
                  <input
                    name="trackStock"
                    type="checkbox"
                    defaultChecked={product?.trackStock ?? true}
                    className="size-4 accent-primary"
                  />
                  Reservar este item nos pedidos
                  <FieldHelp label="Reservar este item nos pedidos">
                    Marcado, o pedido reserva a quantidade e a venda baixa o saldo. Desmarcado, o item segue na venda sem controlar estoque. Serviço nunca reserva.
                  </FieldHelp>
                </label>
                <fieldset className="min-w-0 border-0 p-0 sm:col-span-2">
                  <legend className="mb-1.5 flex items-center gap-1.5 text-sm font-medium">
                    Quando avisar que está acabando
                    <FieldHelp label="Quando avisar que está acabando">
                      Pelas vendas recentes, o mínimo acompanha a média dos últimos 30 dias. Quantidade que eu definir deixa um número fixo. Sem venda recente, o modo automático não gera alerta.
                    </FieldHelp>
                  </legend>
                  <div className="flex flex-col gap-2">
                    {(
                      [
                        ['AUTOMATIC', 'Pelas vendas recentes'],
                        ['MANUAL', 'Quantidade que eu definir'],
                      ] as const
                    ).map(([value, label]) => (
                      <label
                        key={value}
                        className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border px-3 text-sm font-medium"
                      >
                        <input
                          type="radio"
                          name="minimumStockMode"
                          value={value}
                          checked={minimumStockMode === value}
                          onChange={() => setMinimumStockMode(value)}
                          className="size-4 accent-primary"
                        />
                        {label}
                      </label>
                    ))}
                  </div>
                </fieldset>
                {minimumStockMode === 'AUTOMATIC' ? (
                  <Field
                    id="product-coverage-days"
                    label="Dias de cobertura"
                    hint="Quantos dias de venda o mínimo deve cobrir. Em branco, o sistema usa 14."
                    info="Quantos dias de venda o estoque mínimo deve aguentar. Em branco, o sistema usa 14. A conta usa a média vendida nos últimos 30 dias."
                  >
                    <Input
                      id="product-coverage-days"
                      name="coverageDays"
                      type="number"
                      min="1"
                      max="365"
                      step="1"
                      defaultValue={product?.coverageDays ?? ''}
                    />
                  </Field>
                ) : (
                  <Field
                    id="product-minimum-stock"
                    label="Quantidade mínima"
                    hint="Abaixo disso, o estoque marca o item para repor."
                    info="Saldo a partir do qual o estoque avisa para repor. Defina a quantidade que a loja quer manter. Abaixo dela, o item entra no aviso de reposição."
                  >
                    <Input
                      id="product-minimum-stock"
                      name="minimumStock"
                      type="number"
                      min="0"
                      step="0.001"
                      defaultValue={product?.minimumStock ?? ''}
                    />
                  </Field>
                )}
                {editing && product && minimumStockMode === 'AUTOMATIC' ? (
                  <p className="rounded-lg bg-surface-subtle p-3 text-sm text-muted sm:col-span-2">
                    Com as vendas deste item, a sugestão agora é{' '}
                    {formatNumber(product.suggestedMinimumStock ?? 0)}, média de{' '}
                    {formatNumber(product.averageDailySales ?? 0)} por dia. Sem venda recente, não
                    há alerta.
                  </p>
                ) : null}
                <Field
                  id="product-maximum-stock"
                  label="Estoque máximo"
                  hint="Teto para não comprar além da necessidade. Opcional."
                  info="Teto de quantidade para não comprar além do que cabe ou do que a loja quer ter. Opcional. Não bloqueia a venda."
                >
                  <Input
                    id="product-maximum-stock"
                    name="maximumStock"
                    type="number"
                    min="0"
                    step="0.001"
                    defaultValue={product?.maximumStock ?? ''}
                  />
                </Field>
                <Field
                  id="product-storage-type"
                  label="Onde guardar"
                  hint="Opcional. Na entrada da compra, o sistema sugere um endereço deste tipo."
                  info="Tipo de endereço sugerido quando a compra entra no depósito: perto da separação, refrigerado, alto valor e os demais da lista. Vazio deixa o sistema sugerir pelo movimento."
                >
                  <Select
                    id="product-storage-type"
                    name="storageType"
                    defaultValue={product?.storageType ?? ''}
                  >
                    <option value="">Sugerir pelo movimento</option>
                    <option value="PICKING">Perto da separação</option>
                    <option value="GENERAL">Geral</option>
                    <option value="BULK">Armazenagem</option>
                    <option value="RECEIVING">Recebimento</option>
                    <option value="QUARANTINE">Quarentena</option>
                    <option value="RETURNS">Devoluções</option>
                    <option value="COLD">Refrigerado</option>
                    <option value="HIGH_VALUE">Alto valor</option>
                  </Select>
                </Field>
                <Field
                  id="product-location"
                  label="Endereço preferido"
                  hint="Opcional. Os endereços nascem em Estoque, em Localizações."
                  info="Endereço fixo deste item no depósito. Os endereços são criados em Estoque, em Localizações. Sem local fixo, a entrada da compra segue a sugestão do tipo de guarda."
                >
                  <Select
                    id="product-location"
                    name="preferredLocationId"
                    defaultValue={product?.preferredLocationId ?? ''}
                  >
                    <option value="">Sem local fixo</option>
                    {(locations ?? []).map((location) => (
                      <option key={location.id} value={location.id}>
                        {location.code} — {location.name} ({location.warehouseName})
                      </option>
                    ))}
                  </Select>
                </Field>
                {(locations ?? []).length === 0 ? (
                  <p className="text-sm leading-relaxed text-muted sm:col-span-2">
                    Ainda não há endereço cadastrado.{' '}
                    <Link href="/estoque/localizacoes" className="font-semibold text-primary">
                      Criar localização
                    </Link>
                  </p>
                ) : null}
              </>
            )}
          </FormSection>

          <FormSection
            id="fiscal"
            title="Fiscal"
            description={
              catalogLocked
                ? 'Sua função não altera custo, estoque mínimo nem dados fiscais do produto.'
                : 'Estes códigos ficam no produto. IBS e CBS só entram na nota quando a empresa ligar o envio.'
            }
            disabled={catalogLocked}
          >
            <Field
              id="product-ncm"
              label="NCM"
              hint="8 números. Identifica o produto na nota."
              info="Código de 8 números que identifica o produto na nota. A emissão exige este campo. O número vem da tabela NCM, com o contador. Sem ele, a nota deste item não sai."
            >
              <Input
                id="product-ncm"
                name="ncm"
                inputMode="numeric"
                maxLength={8}
                placeholder="00000000"
                defaultValue={product?.ncm ?? ''}
              />
            </Field>
            <Field
              id="product-cest"
              label="CEST"
              hint="7 números. Só para item com substituição tributária."
              info="Código de 7 números para item com substituição tributária. Deixe vazio quando o produto não tem essa regra. O sistema guarda o código; a apuração fica com o contador."
            >
              <Input
                id="product-cest"
                name="cest"
                inputMode="numeric"
                maxLength={7}
                placeholder="0000000"
                defaultValue={product?.cest ?? ''}
              />
            </Field>
            <Field
              id="product-origin"
              label="Origem"
              hint="0 é nacional. De 1 a 8 é importado."
              info="Origem da mercadoria na nota. Use 0 para produto nacional. De 1 a 8 é importado, conforme a tabela do contador. O sistema grava o número informado."
            >
              <Input
                id="product-origin"
                name="originCode"
                inputMode="numeric"
                maxLength={1}
                placeholder="0"
                defaultValue={product?.originCode ?? ''}
              />
            </Field>
            <Field
              id="product-cfop-internal"
              label="CFOP dentro do estado"
              hint="4 números."
              info="Código de 4 números da operação quando o cliente está no mesmo estado da loja. A emissão da nota exige o CFOP. O número certo vem do contador, como a venda de mercadoria."
            >
              <Input
                id="product-cfop-internal"
                name="cfopInternal"
                inputMode="numeric"
                maxLength={4}
                defaultValue={product?.cfopInternal ?? ''}
              />
            </Field>
            <Field
              id="product-cfop-interstate"
              label="CFOP para outro estado"
              hint="4 números."
              info="Código de 4 números usado quando o cliente está em outro estado. A nota interestadual pede este CFOP. Deixe o número que o contador indicar para venda fora do estado."
            >
              <Input
                id="product-cfop-interstate"
                name="cfopInterstate"
                inputMode="numeric"
                maxLength={4}
                defaultValue={product?.cfopInterstate ?? ''}
              />
            </Field>
            <Field
              id="product-icms-cst"
              label="CST do ICMS"
              hint="Para regime normal."
              info="Situação do ICMS no regime normal. O sistema grava este código na nota e não calcula o imposto a partir dele. No Simples Nacional, use o CSOSN. O código vem do contador."
            >
              <Input
                id="product-icms-cst"
                name="icmsCst"
                inputMode="numeric"
                maxLength={3}
                defaultValue={product?.icmsCst ?? ''}
              />
            </Field>
            <Field
              id="product-csosn"
              label="CSOSN"
              hint="Para Simples Nacional. Use este ou o CST, conforme o regime da empresa."
              info="Situação do ICMS no Simples Nacional. Preencha este campo quando a empresa é do Simples. No regime normal, use o CST do ICMS. O sistema grava o código e não apura o imposto."
            >
              <Input
                id="product-csosn"
                name="icmsCsosn"
                inputMode="numeric"
                maxLength={4}
                defaultValue={product?.icmsCsosn ?? ''}
              />
            </Field>
            <Field
              id="product-pis"
              label="CST do PIS"
              info="Situação do PIS na nota. O sistema grava o código informado. A memória de PIS usa a alíquota deste produto, não este código. O número vem do contador."
            >
              <Input
                id="product-pis"
                name="pisCst"
                inputMode="numeric"
                maxLength={2}
                defaultValue={product?.pisCst ?? ''}
              />
            </Field>
            <Field
              id="product-cofins"
              label="CST da COFINS"
              info="Situação da COFINS na nota. O sistema grava o código informado. A memória de COFINS usa a alíquota deste produto, não este código. O número vem do contador."
            >
              <Input
                id="product-cofins"
                name="cofinsCst"
                inputMode="numeric"
                maxLength={2}
                defaultValue={product?.cofinsCst ?? ''}
              />
            </Field>
            <Field
              id="product-icms-rate"
              label="Alíquota de ICMS (%)"
              info="Percentual que o sistema multiplica pelo valor da linha para a memória de ICMS. Vazio deixa esse valor sem cálculo. Não é IBS e não é o XML da SEFAZ. Confirme o percentual com o contador."
            >
              <Input
                id="product-icms-rate"
                name="icmsRate"
                type="number"
                min="0"
                max="100"
                step="0.01"
                inputMode="decimal"
                defaultValue={product?.icmsRate ?? ''}
              />
            </Field>
            <Field
              id="product-icms-destination-rate"
              label="ICMS interno de destino (%)"
              info="Alíquota interna do estado de destino. Entra só no DIFAL da NF-e interestadual para consumidor final. Vazio impede essa nota real até o contador preencher."
            >
              <Input
                id="product-icms-destination-rate"
                name="icmsDestinationRate"
                type="number"
                min="0"
                max="100"
                step="0.01"
                inputMode="decimal"
                defaultValue={product?.icmsDestinationRate ?? ''}
              />
            </Field>
            <Field
              id="product-pis-rate"
              label="Alíquota de PIS (%)"
              info="Percentual que o sistema multiplica pelo valor da linha para a memória de PIS. Vazio deixa esse valor sem cálculo. Não é CBS. Confirme o percentual com o contador."
            >
              <Input
                id="product-pis-rate"
                name="pisRate"
                type="number"
                min="0"
                max="100"
                step="0.01"
                inputMode="decimal"
                defaultValue={product?.pisRate ?? ''}
              />
            </Field>
            <Field
              id="product-cofins-rate"
              label="Alíquota de COFINS (%)"
              info="Percentual que o sistema multiplica pelo valor da linha para a memória de COFINS. Vazio deixa esse valor sem cálculo. Não é CBS. Confirme o percentual com o contador."
            >
              <Input
                id="product-cofins-rate"
                name="cofinsRate"
                type="number"
                min="0"
                max="100"
                step="0.01"
                inputMode="decimal"
                defaultValue={product?.cofinsRate ?? ''}
              />
            </Field>
            <Field
              id="product-ibs-cst"
              label="CST do IBS e da CBS"
              hint="3 dígitos. Ainda não sai na nota."
              info="Código de 3 dígitos da tabela nacional do IBS e da CBS. O cClassTrib começa com estes dígitos. Só o CST 000, tributação integral, tem cálculo pronto. Outros códigos ficam gravados, sem o sistema inventar redução ou isenção. A nota não envia este grupo enquanto a empresa não ligar IBS e CBS."
            >
              <Input
                id="product-ibs-cst"
                name="ibsCbsCst"
                inputMode="numeric"
                maxLength={3}
                defaultValue={product?.ibsCbsCst ?? ''}
              />
            </Field>
            <Field
              id="product-c-class-trib"
              label="cClassTrib"
              hint="6 dígitos da tabela nacional."
              info="Classificação tributária de 6 dígitos. Os 3 primeiros repetem o CST. Copie o código do contador, da tabela nacional. O Kommex não traz essa tabela e não envia o grupo na nota até a empresa ligar o envio."
            >
              <Input
                id="product-c-class-trib"
                name="cClassTrib"
                inputMode="numeric"
                maxLength={6}
                defaultValue={product?.cClassTrib ?? ''}
              />
            </Field>
          </FormSection>

          <FormSection
            id="logistica"
            title="Logística"
            description="Peso em quilos. Nas três medidas, use sempre a mesma unidade."
          >
            <Field
              id="product-gross-weight"
              label="Peso bruto (kg)"
              hint="Com a embalagem."
              info="Peso do item com a embalagem, em quilos. Serve para frete e cubagem. Opcional. Não pode ser menor que o peso líquido."
            >
              <Input
                id="product-gross-weight"
                name="grossWeight"
                type="number"
                min="0"
                step="0.001"
                inputMode="decimal"
                defaultValue={product?.grossWeight ?? ''}
              />
            </Field>
            <Field
              id="product-net-weight"
              label="Peso líquido (kg)"
              hint="Sem a embalagem. Não pode passar do bruto."
              info="Peso do item sem a embalagem, em quilos. Não pode passar do peso bruto. Opcional, para nota e frete."
            >
              <Input
                id="product-net-weight"
                name="netWeight"
                type="number"
                min="0"
                step="0.001"
                inputMode="decimal"
                defaultValue={product?.netWeight ?? ''}
              />
            </Field>
            <Field
              id="product-length"
              label="Comprimento"
              info="Medida do volume para frete. Use a mesma unidade em comprimento, largura e altura. Opcional."
            >
              <Input
                id="product-length"
                name="dimensionsLength"
                type="number"
                min="0"
                step="0.01"
                inputMode="decimal"
                defaultValue={product?.dimensionsLength ?? ''}
              />
            </Field>
            <Field
              id="product-width"
              label="Largura"
              info="Medida do volume para frete. Use a mesma unidade do comprimento e da altura. Opcional."
            >
              <Input
                id="product-width"
                name="dimensionsWidth"
                type="number"
                min="0"
                step="0.01"
                inputMode="decimal"
                defaultValue={product?.dimensionsWidth ?? ''}
              />
            </Field>
            <Field
              id="product-height"
              label="Altura"
              info="Medida do volume para frete. Use a mesma unidade do comprimento e da largura. Opcional."
            >
              <Input
                id="product-height"
                name="dimensionsHeight"
                type="number"
                min="0"
                step="0.01"
                inputMode="decimal"
                defaultValue={product?.dimensionsHeight ?? ''}
              />
            </Field>
          </FormSection>

          <FormSection
            id="embalagens"
            title="Embalagens de venda"
            description={
              editing
                ? 'Cadastre caixa, fardo ou pacote e quantas unidades cada um representa.'
                : 'Salve o produto antes de cadastrar caixa, fardo ou pacote.'
            }
          >
            {editing && product ? (
              <div className="space-y-4 sm:col-span-2">
                {packageError ? <InlineAlert>{packageError}</InlineAlert> : null}
                {packages?.length ? (
                  <div className="divide-y rounded-xl border">
                    {packages.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-3 p-3 text-sm"
                      >
                        <span>
                          <strong>{item.name}</strong>
                          <span className="ml-2 text-muted">
                            {formatNumber(Number(item.factor))} unidades
                            {item.barcode ? ` · ${item.barcode}` : ''}
                          </span>
                        </span>
                        <Button
                          type="button"
                          variant="ghost"
                          className="size-10 px-0 text-danger"
                          aria-label={`Remover embalagem ${item.name}`}
                          onClick={() => void removePackage(item.id)}
                        >
                          <IconTrash className="size-4" />
                        </Button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-muted">Nenhuma embalagem cadastrada.</p>
                )}
                <div className="grid items-end gap-4 md:grid-cols-[minmax(0,1fr)_9rem_minmax(0,1fr)_auto]">
                  <Field
                    id="package-name"
                    label="Nome"
                    info="Nome da embalagem de venda, como caixa ou fardo. No PDV, esta embalagem troca a unidade da linha."
                  >
                    <Input
                      id="package-name"
                      placeholder="Ex.: Caixa com 12"
                      value={packageName}
                      onChange={(event) => setPackageName(event.target.value)}
                    />
                  </Field>
                  <Field
                    id="package-factor"
                    label="Unidades"
                    info="Quantas unidades do produto cabem nesta embalagem. Uma caixa com 12 sai como 12 no estoque quando a venda usa essa embalagem."
                  >
                    <Input
                      id="package-factor"
                      type="number"
                      min="0.001"
                      step="0.001"
                      value={packageFactor}
                      onChange={(event) => setPackageFactor(event.target.value)}
                    />
                  </Field>
                  <Field
                    id="package-barcode"
                    label="Código de barras"
                    info="Código da embalagem, se a caixa tem um número diferente do produto. O leitor pode achar a embalagem por este código. Opcional."
                  >
                    <Input
                      id="package-barcode"
                      value={packageBarcode}
                      onChange={(event) => setPackageBarcode(event.target.value)}
                    />
                  </Field>
                  <Button
                    type="button"
                    disabled={
                      !packageName.trim() || !((parseLocalizedDecimal(packageFactor) ?? 0) > 0)
                    }
                    onClick={() => void createPackage()}
                  >
                    <IconPlus className="size-4" />
                    Adicionar
                  </Button>
                </div>
              </div>
            ) : (
              <p className="text-sm text-muted sm:col-span-2">
                Termine este cadastro. Depois, a seção de embalagens ficará disponível na edição.
              </p>
            )}
          </FormSection>

          <FormSection
            id="observacoes"
            title="Observações"
            description="Só a equipe vê. Não sai no pedido nem para o cliente."
          >
            <div className="sm:col-span-2">
              <Field
                id="product-notes"
                label="Anotação interna"
                info="Lembrete só para a equipe. Não sai no pedido, no cupom nem para o cliente. Use para validade, fornecedor habitual ou um cuidado na entrada."
              >
                <Textarea
                  id="product-notes"
                  name="notes"
                  className="min-h-32"
                  placeholder="Ex.: conferir validade na entrada"
                  defaultValue={product?.notes ?? ''}
                />
              </Field>
            </div>
          </FormSection>
        </div>
        <FormAside title="O que ainda falta">
          {pending.length ? (
            pending.map((item) => (
              <p key={item.id}>
                <a href={`#${item.id}`} className="font-medium text-foreground hover:text-primary">
                  {item.label}.
                </a>{' '}
                {item.note}
              </p>
            ))
          ) : (
            <p>Este cadastro já tem o que a venda, o caixa e o estoque precisam para começar.</p>
          )}
        </FormAside>
      </div>
      <FormActions>
        <Button variant="secondary" asChild>
          <Link href={editing && product ? `/produtos/${product.id}` : '/produtos'}>Cancelar</Link>
        </Button>
        <Button type="submit" disabled={submitting}>
          <IconDeviceFloppy className="size-4" />
          {submitting ? 'Salvando...' : editing ? 'Salvar alterações' : 'Cadastrar produto'}
        </Button>
      </FormActions>
    </form>
  );
}

interface ProductPackage {
  id: string;
  name: string;
  factor: string | number;
  barcode: string | null;
}

interface SalePreview {
  salePrice: string | null;
  fromMarkup: boolean;
  cost: string | null;
  profit: string | null;
  belowCost: boolean;
  belowMinimum: boolean;
}

function SalePriceNote({ preview }: { preview: SalePreview | null }): React.ReactNode {
  if (!preview?.salePrice) {
    return (
      <p className="text-sm leading-relaxed text-muted sm:col-span-2">
        Com custo e margem, o preço gravado sai dessa conta. Sem margem, vale o preço digitado.
      </p>
    );
  }
  const sale = formatCurrency(Number(preview.salePrice));
  return (
    <div className="rounded-xl bg-surface-subtle p-4 text-sm leading-relaxed sm:col-span-2">
      <p>
        {preview.fromMarkup
          ? `Preço que será gravado: ${sale}. O número digitado fica de reserva.`
          : `Preço de venda: ${sale}.`}
      </p>
      {preview.profit ? (
        <p className={preview.belowCost ? 'mt-1 font-semibold text-danger' : 'mt-1 font-semibold'}>
          {preview.belowCost ? 'Prejuízo' : 'Lucro'} {formatCurrency(Math.abs(Number(preview.profit)))} em relação ao custo.
        </p>
      ) : (
        <p className="mt-1 text-muted">Sem custo, o lucro fica em branco.</p>
      )}
      {preview.belowMinimum ? (
        <p className="mt-1 font-semibold text-danger">Este preço fica abaixo do mínimo e o cadastro não salva.</p>
      ) : null}
      {preview.fromMarkup ? (
        <p className="mt-2 text-muted">
          Uma compra recebida troca o custo. Para o preço acompanhar, use Atualizar pelo markup na lista de produtos.
        </p>
      ) : null}
    </div>
  );
}
