'use client';

import type {
  ListingAttribute,
  MarketplaceAttributeField,
  MarketplaceAttributeResult,
  MarketplaceChannel,
  MarketplaceLogisticOption,
  MarketplaceProductView,
} from '@kommex/contracts';
import { useEffect, useMemo, useState } from 'react';

import { Button } from '@/components/ui/button';
import { InlineAlert } from '@/components/ui/feedback';
import { Field, Input, Select, Textarea } from '@/components/ui/fields';
import { isListingImage, listingImageSrc } from '@/lib/listing-photo';
import { ListingFee, parseReais, reaisFromAmount, reaisFromTyping, warmListingFee } from './listing-fee';
import { ListingPhotos, ListingPreview } from './listing-photos';
import { apiFetch } from '@/lib/api';
import { formatCurrency } from '@/lib/format';
import { searchProducts } from '@/lib/product-search';
import { AmazonFields, amazonExtraAttributes } from './amazon-fields';
import { ChannelLogo } from './channel-logo';
import type { ListingDraft } from './listing-form';
import { describeFailure, detailFor } from '@/lib/failure';

const STEPS = ['Canal', 'Produto', 'Título', 'Preço', 'Detalhes', 'Revisão'] as const;

const SHIPPING = {
  drop_off: { mode: 'me2', logistic: 'drop_off', label: 'Mercado Envios, você leva no ponto' },
  cross_docking: { mode: 'me2', logistic: 'cross_docking', label: 'Mercado Envios, a coleta passa aí' },
  self_service: { mode: 'me2', logistic: 'self_service', label: 'Mercado Envios Flex' },
  fulfillment: { mode: 'me2', logistic: 'fulfillment', label: 'Mercado Envios Full' },
  own: { mode: 'me1', logistic: 'default', label: 'Envio próprio' },
  none: { mode: 'not_specified', logistic: 'not_specified', label: 'Sem envio informado' },
} as const;

const LISTING_TYPE_HINT = {
  gold_special: 'Tarifa menor e menos destaque. Sem parcelamento sem juros por sua conta.',
  gold_pro: 'Mais destaque e parcelamento sem juros. A tarifa de venda é maior.',
  free: 'Sem tarifa de venda, com cota limitada e a menor exposição.',
} as const;

function parseDecimal(value: string): number | null {
  const normalized = value.trim().replace(/\s/g, '').replace(',', '.');
  if (!normalized) return null;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

export function ListingWizard({
  products,
  disabled,
  onSubmit,
}: {
  products: MarketplaceProductView[];
  disabled: boolean;
  onSubmit: (draft: ListingDraft) => void;
}): React.ReactNode {
  const [step, setStep] = useState(0);
  const [channel, setChannel] = useState<MarketplaceChannel | null>(null);
  const [query, setQuery] = useState('');
  const [productId, setProductId] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('');
  const [condition, setCondition] = useState<'NEW' | 'USED'>('NEW');
  const [brand, setBrand] = useState('');
  const [gtin, setGtin] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [images, setImages] = useState<string[]>([]);
  const [weightKg, setWeightKg] = useState('');
  const [lengthCm, setLengthCm] = useState('');
  const [widthCm, setWidthCm] = useState('');
  const [heightCm, setHeightCm] = useState('');
  const [bullets, setBullets] = useState('');
  const [manufacturer, setManufacturer] = useState('');
  const [searchTerms, setSearchTerms] = useState('');
  const [color, setColor] = useState('');
  const [size, setSize] = useState('');
  const [listingType, setListingType] = useState<'gold_special' | 'gold_pro' | 'free'>('gold_special');
  const [shipping, setShipping] = useState<keyof typeof SHIPPING>('drop_off');
  const [warrantyType, setWarrantyType] = useState<'NONE' | 'SELLER' | 'FACTORY'>('NONE');
  const [warrantyDays, setWarrantyDays] = useState('');
  const [logisticId, setLogisticId] = useState('');
  const [logistics, setLogistics] = useState<MarketplaceLogisticOption[]>([]);
  const [fields, setFields] = useState<MarketplaceAttributeField[]>([]);
  const [attributeValues, setAttributeValues] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [loadingFields, setLoadingFields] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const selected = products.find((item) => item.id === productId) ?? null;
  const titleMax = channel === 'SHOPEE' ? 120 : channel === 'AMAZON' ? 200 : 60;

  useEffect(() => {
    if (!channel) return;
    const timer = window.setTimeout(() => {
      warmListingFee({
        channel,
        price,
        productId,
        categoryId,
        listingType: channel === 'MERCADO_LIVRE' ? listingType : undefined,
        shippingMode: channel === 'MERCADO_LIVRE' ? SHIPPING[shipping].mode : undefined,
        logisticType: channel === 'MERCADO_LIVRE' ? SHIPPING[shipping].logistic : undefined,
      });
    }, 200);
    return () => window.clearTimeout(timer);
  }, [channel, price, productId, categoryId, listingType, shipping]);
  const matches = useMemo(() => {
    const text = query.trim();
    if (text.length < 2) return [];
    return searchProducts(products, text, 8);
  }, [products, query]);

  useEffect(() => {
    if (channel !== 'SHOPEE') return;
    let cancelled = false;
    void apiFetch<MarketplaceLogisticOption[]>('marketplace/logistics')
      .then((options) => {
        if (!cancelled) setLogistics(options);
      })
      .catch(() => {
        if (!cancelled) setLogistics([]);
      });
    return () => {
      cancelled = true;
    };
  }, [channel]);

  function chooseChannel(next: MarketplaceChannel) {
    setChannel(next);
    setCategoryId('');
    setFields([]);
    setNotice(null);
    setFormError(null);
  }

  function chooseProduct(product: MarketplaceProductView) {
    setProductId(product.id);
    setTitle(product.name);
    setDescription(product.description ?? '');
    const nextPrice = reaisFromAmount(product.price);
    setPrice(nextPrice);
    if (channel) {
      warmListingFee({
        channel,
        price: nextPrice,
        productId: product.id,
        listingType: channel === 'MERCADO_LIVRE' ? listingType : undefined,
        shippingMode: channel === 'MERCADO_LIVRE' ? SHIPPING[shipping].mode : undefined,
        logisticType: channel === 'MERCADO_LIVRE' ? SHIPPING[shipping].logistic : undefined,
      });
    }
    setBrand(product.brand ?? '');
    setGtin(product.barcode ?? '');
    setWeightKg(product.grossWeight ?? '');
    setLengthCm(product.dimensionsLength ?? '');
    setWidthCm(product.dimensionsWidth ?? '');
    setHeightCm(product.dimensionsHeight ?? '');
    setFormError(null);
  }

  function stepError(): string | null {
    if (step === 0 && !channel) return 'Escolha o marketplace.';
    if (step === 1 && !selected) return 'Escolha um produto do estoque.';
    if (step === 2) {
      if (title.trim().length < 20 || title.trim().length > titleMax) {
        return `O título precisa ter entre 20 e ${titleMax} caracteres.`;
      }
      if (description.trim().length < 20) return 'A descrição precisa ter pelo menos 20 caracteres.';
    }
    if (step === 3) {
      const parsedPrice = parseReais(price);
      if (parsedPrice == null || parsedPrice <= 0) return 'Informe o preço do anúncio, maior que zero.';
    }
    if (step === 4) return detailsError();
    return null;
  }

  function detailsError(): string | null {
    const imageUrls = images.map((image) => image.trim()).filter(Boolean);
    if (imageUrls.length === 0 || imageUrls.some((image) => !isListingImage(image))) {
      return 'Adicione pelo menos uma foto. A primeira é a capa.';
    }
    if (channel === 'SHOPEE') {
      if (!/^\d+$/.test(categoryId.trim())) return 'A categoria da Shopee é o número da categoria.';
      if ([weightKg, lengthCm, widthCm, heightCm].some((value) => parseDecimal(value) == null)) {
        return 'A Shopee exige peso em quilos e as três medidas da embalagem, em centímetros.';
      }
    }
    if (channel === 'MERCADO_LIVRE') {
      if (!categoryId.trim()) return 'Informe a categoria do Mercado Livre.';
      const parsedDays = warrantyDays.trim() ? parseDecimal(warrantyDays) : null;
      if (warrantyType !== 'NONE' && (parsedDays == null || parsedDays < 1)) return 'Informe os dias da garantia.';
    }
    if (channel === 'AMAZON') {
      if (!/^[A-Za-z0-9_]{2,80}$/.test(categoryId.trim())) {
        return 'O tipo de produto da Amazon usa letras, números e sublinhado. Exemplo: LUGGAGE.';
      }
      if (!brand.trim()) return 'A Amazon exige a marca.';
      if (!/^\d{8,14}$/.test(gtin.trim())) return 'A Amazon exige o EAN, com 8 a 14 dígitos.';
      if (imageUrls.some((image) => !image.startsWith('https://'))) {
        return 'A Amazon exige foto em endereço https público. O envio interno do Kommex não serve neste canal.';
      }
    }
    const missing = fields.find((field) => field.required && !attributeValues[field.id]?.trim());
    if (missing) return `Preencha o campo obrigatório: ${missing.name}.`;
    return null;
  }

  function advance() {
    const message = stepError();
    setFormError(message);
    if (message) return;
    setStep((current) => Math.min(current + 1, STEPS.length - 1));
  }

  async function loadAttributes() {
    if (!channel || !categoryId.trim()) {
      setNotice('Informe a categoria para carregar os campos obrigatórios.');
      return;
    }
    setLoadingFields(true);
    setNotice(null);
    try {
      const params = new URLSearchParams({ channel, categoryId: categoryId.trim() });
      const result = await apiFetch<MarketplaceAttributeResult>(`marketplace/attributes?${params.toString()}`);
      setFields(result.fields);
      setNotice(result.notice);
    } catch (error) {
      setFields([]);
      setNotice(describeFailure(error, 'Não foi possível consultar a categoria.'));
    } finally {
      setLoadingFields(false);
    }
  }

  function submit() {
    const message = detailsError();
    setFormError(message);
    if (message || !channel || !selected) return;
    const parsedPrice = parseReais(price);
    const parsedWeight = parseDecimal(weightKg);
    const parsedLength = parseDecimal(lengthCm);
    const parsedWidth = parseDecimal(widthCm);
    const parsedHeight = parseDecimal(heightCm);
    const parsedDays = warrantyDays.trim() ? parseDecimal(warrantyDays) : null;
    if (parsedPrice == null) return;
    const attributes: ListingAttribute[] = [
      ...fields
        .map((field) => ({ id: field.id, value: (attributeValues[field.id] ?? '').trim() }))
        .filter((attribute) => attribute.value),
      ...(channel === 'AMAZON' ? amazonExtraAttributes({ bullets, manufacturer, searchTerms, color, size }) : []),
    ];
    onSubmit({
      productId: selected.id,
      channel,
      categoryId: categoryId.trim(),
      title: title.trim(),
      description: description.trim(),
      price: parsedPrice,
      condition,
      brand: brand.trim() || undefined,
      gtin: gtin.trim() || undefined,
      imageUrls: images.map((image) => image.trim()).filter(Boolean),
      weightKg: channel === 'MERCADO_LIVRE' ? undefined : parsedWeight ?? undefined,
      packageLengthCm: channel === 'MERCADO_LIVRE' ? undefined : parsedLength ?? undefined,
      packageWidthCm: channel === 'MERCADO_LIVRE' ? undefined : parsedWidth ?? undefined,
      packageHeightCm: channel === 'MERCADO_LIVRE' ? undefined : parsedHeight ?? undefined,
      listingType: channel === 'MERCADO_LIVRE' ? listingType : undefined,
      warrantyType: channel === 'MERCADO_LIVRE' ? warrantyType : undefined,
      warrantyDays: channel === 'MERCADO_LIVRE' && warrantyType !== 'NONE' && parsedDays != null ? parsedDays : undefined,
      logisticId: channel === 'SHOPEE' && logisticId ? Number(logisticId) : undefined,
      attributes,
    });
  }

  return (
    <section className="space-y-5 rounded-xl border border-border bg-surface p-4 sm:p-5">
      <div>
        <h2 className="text-base font-semibold">Anunciar um produto do estoque</h2>
        <p className="mt-1 text-sm text-muted">
          O anúncio usa o saldo do Kommex. Cada etapa guarda título, preço e os dados do canal escolhido.
        </p>
      </div>
      <ol className="flex flex-wrap gap-2">
        {STEPS.map((label, index) => (
          <li key={label}>
            <button
              type="button"
              className={`rounded-full px-3 py-1 text-xs font-semibold ${
                index === step ? 'bg-primary text-on-primary' : 'bg-surface-subtle text-muted'
              }`}
              onClick={() => {
                if (index < step) {
                  setFormError(null);
                  setStep(index);
                }
              }}
            >
              {index + 1}. {label}
            </button>
          </li>
        ))}
      </ol>

      {step === 0 ? (
        <div className="grid gap-3 md:grid-cols-3">
          {(
            [
              ['MERCADO_LIVRE', 'Mercado Livre'],
              ['SHOPEE', 'Shopee'],
              ['AMAZON', 'Amazon'],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              className={`flex flex-col items-center gap-3 rounded-xl border px-4 py-6 ${
                channel === value ? 'border-primary bg-primary-soft' : 'border-border bg-surface hover:bg-surface-subtle'
              }`}
              onClick={() => chooseChannel(value)}
            >
              <ChannelLogo channel={value} />
              <span className="text-sm font-semibold">{label}</span>
            </button>
          ))}
        </div>
      ) : null}

      {step === 1 ? (
        <div className="space-y-3">
          <Field id="listing-search" label="Buscar no estoque" hint="Nome, marca, código ou um trecho de cada palavra.">
            <Input
              id="listing-search"
              value={query}
              autoFocus
              placeholder="Nome, marca ou código"
              onChange={(event) => setQuery(event.target.value)}
            />
          </Field>
          {selected ? (
            <p className="rounded-xl bg-primary-soft px-3 py-2 text-sm">
              Selecionado: <strong className="font-semibold">{selected.name}</strong>
              <span className="text-muted"> · {selected.sku} · {selected.availableQuantity} un.</span>
            </p>
          ) : null}
          {query.trim().length < 2 ? (
            <p className="text-sm text-muted">Digite para buscar no estoque.</p>
          ) : matches.length === 0 ? (
            <p className="text-sm text-muted">Nenhum item encontrado.</p>
          ) : (
            <ul className="space-y-2">
              {matches.map((product) => (
                <li key={product.id}>
                  <button
                    type="button"
                    className={`flex w-full items-center justify-between gap-3 rounded-xl border px-3 py-3 text-left ${
                      product.id === productId ? 'border-primary bg-primary-soft' : 'border-border hover:bg-surface-subtle'
                    }`}
                    onClick={() => chooseProduct(product)}
                  >
                    <span>
                      <span className="block font-semibold">{product.name}</span>
                      <span className="text-sm text-muted">{product.sku}{product.brand ? ` · ${product.brand}` : ''}</span>
                    </span>
                    <span className="shrink-0 text-sm">{formatCurrency(Number(product.price))}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}

      {step === 2 ? (
        <div className="grid gap-3">
          <Field
            id="listing-title"
            label="Título do anúncio"
            required
            hint={`${title.trim().length} de ${titleMax} caracteres.`}
            info="É o nome que o comprador vê na busca. O Mercado Livre aceita de 20 a 60 caracteres. A Shopee aceita de 20 a 120. Fora disso, o canal recusa o anúncio."
          >
            <Input id="listing-title" value={title} maxLength={titleMax} onChange={(event) => setTitle(event.target.value)} />
          </Field>
          <Field
            id="listing-description"
            label="Descrição"
            required
            hint={`${description.trim().length} de 3000 caracteres. Mínimo 20.`}
            info="Texto que o comprador lê dentro do anúncio. Precisa ter pelo menos 20 caracteres. Os campos extras da categoria são outra coisa e aparecem no passo de detalhes."
          >
            <Textarea id="listing-description" value={description} maxLength={3000} onChange={(event) => setDescription(event.target.value)} />
          </Field>
          <Field
            id="listing-condition"
            label="Condição"
            required
            info="Novo é produto sem uso. Usado é produto que já foi usado. O anúncio precisa dizer o estado real, porque algumas categorias não aceitam usado."
          >
            <Select id="listing-condition" value={condition} onChange={(event) => setCondition(event.target.value as 'NEW' | 'USED')}>
              <option value="NEW">Novo</option>
              <option value="USED">Usado</option>
            </Select>
          </Field>
        </div>
      ) : null}

      {step === 3 ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            id="listing-price"
            label="Preço do anúncio"
            required
            hint="Valor que o comprador vê neste canal."
            info="É o preço que o comprador vê neste anúncio. A tarifa abaixo é a consulta do canal para este preço. No Mercado Livre ela fica mais precisa depois da categoria, do tipo de anúncio e do envio."
          >
            <Input
              id="listing-price"
              value={price}
              inputMode="numeric"
              placeholder="R$ 0,00"
              onChange={(event) => setPrice(reaisFromTyping(event.target.value))}
            />
          </Field>
          {channel === 'MERCADO_LIVRE' ? (
            <Field
              id="listing-price-type"
              label="Tipo de anúncio"
              required
              hint={LISTING_TYPE_HINT[listingType]}
              info="Clássico, Premium e Grátis mudam a tarifa. A conta abaixo atualiza na hora para o tipo escolhido."
            >
              <Select id="listing-price-type" value={listingType} onChange={(event) => setListingType(event.target.value as typeof listingType)}>
                <option value="gold_special">Clássico</option>
                <option value="gold_pro">Premium</option>
                <option value="free">Grátis</option>
              </Select>
            </Field>
          ) : null}
          <ListingFee
            channel={channel}
            price={price}
            productId={productId}
            categoryId={categoryId}
            listingType={channel === 'MERCADO_LIVRE' ? listingType : undefined}
            shippingMode={channel === 'MERCADO_LIVRE' ? SHIPPING[shipping].mode : undefined}
            logisticType={channel === 'MERCADO_LIVRE' ? SHIPPING[shipping].logistic : undefined}
          />
          <Field id="listing-stock" label="Estoque disponível" hint="Somente leitura. Vem do saldo do Kommex.">
            <Input id="listing-stock" readOnly value={selected ? String(selected.availableQuantity) : '0'} />
          </Field>
          <Field
            id="listing-brand"
            label="Marca"
            required={channel === 'AMAZON'}
            info={channel === 'AMAZON' ? 'A Amazon exige a marca.' : 'Se ficar vazio, o anúncio segue sem marca. Algumas categorias pedem a marca em outro campo, que aparece depois de carregar a categoria.'}
          >
            <Input id="listing-brand" value={brand} maxLength={120} onChange={(event) => setBrand(event.target.value)} />
          </Field>
          <Field
            id="listing-gtin"
            label="Código de barras"
            required={channel === 'AMAZON'}
            info={channel === 'AMAZON' ? 'A Amazon exige o EAN, com 8 a 14 dígitos.' : 'É o EAN ou GTIN impresso na embalagem. O marketplace usa para achar o produto no catálogo. Se não tiver, deixe em branco.'}
          >
            <Input id="listing-gtin" value={gtin} maxLength={20} onChange={(event) => setGtin(event.target.value)} />
          </Field>
        </div>
      ) : null}

      {step === 4 ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {channel === 'MERCADO_LIVRE' ? (
            <>
              <Field
                id="ml-category"
                label="Categoria do Mercado Livre"
                required
                hint="Código da categoria, por exemplo MLB1055."
                info="Categoria é o departamento do anúncio no Mercado Livre, como televisão ou alimento. O código começa com MLB e uns números, por exemplo MLB1055. Esse código define as informações extras e a tarifa desta seção. Você copia o código na página da categoria, dentro do Mercado Livre."
              >
                <Input id="ml-category" value={categoryId} maxLength={40} onChange={(event) => setCategoryId(event.target.value)} />
              </Field>
              <Field
                id="ml-type"
                label="Tipo de anúncio"
                required
                hint={LISTING_TYPE_HINT[listingType]}
                info="Clássico tem tarifa menor e menos destaque. Premium tem mais destaque e parcelamento sem juros, com tarifa maior. Grátis não cobra tarifa de venda, mas a cota é limitada e a exposição é a menor. A categoria pode não liberar o grátis. O valor mostrado é o que o Mercado Livre devolve para este tipo."
              >
                <Select id="ml-type" value={listingType} onChange={(event) => setListingType(event.target.value as typeof listingType)}>
                  <option value="gold_special">Clássico</option>
                  <option value="gold_pro">Premium</option>
                  <option value="free">Grátis</option>
                </Select>
              </Field>
              <Field
                id="ml-shipping"
                label="Envio"
                info="O tipo de envio muda a taxa fixa que o Mercado Livre inclui na tarifa. Mercado Envios é a logística deles. Envio próprio é o frete que você combina. Sem envio informado, a consulta não usa um modo de frete."
              >
                <Select id="ml-shipping" value={shipping} onChange={(event) => setShipping(event.target.value as keyof typeof SHIPPING)}>
                  {Object.entries(SHIPPING).map(([value, option]) => (
                    <option key={value} value={value}>
                      {option.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <ListingFee
                channel={channel}
                price={price}
                productId={productId}
                categoryId={categoryId}
                listingType={listingType}
                shippingMode={SHIPPING[shipping].mode}
                logisticType={SHIPPING[shipping].logistic}
              />
              <Field
                id="ml-warranty"
                label="Garantia"
                info="Sem garantia deixa isso escrito no anúncio. Garantia do vendedor significa que você responde pelo prazo. Garantia de fábrica usa o prazo do fabricante."
              >
                <Select id="ml-warranty" value={warrantyType} onChange={(event) => setWarrantyType(event.target.value as typeof warrantyType)}>
                  <option value="NONE">Sem garantia</option>
                  <option value="SELLER">Garantia do vendedor</option>
                  <option value="FACTORY">Garantia de fábrica</option>
                </Select>
              </Field>
              <Field
                id="ml-days"
                label="Dias de garantia"
                info="Quantos dias de garantia aparecem para o comprador. Fica obrigatório quando a garantia é do vendedor ou de fábrica."
              >
                <Input id="ml-days" inputMode="numeric" value={warrantyDays} disabled={warrantyType === 'NONE'} onChange={(event) => setWarrantyDays(event.target.value)} />
              </Field>
            </>
          ) : channel === 'SHOPEE' ? (
            <>
              <Field
                id="shopee-category"
                label="Categoria da Shopee"
                required
                hint="Número da categoria na Shopee."
                info="Categoria é o departamento do anúncio na Shopee. Lá ela é só um número, sem letras. Esse número define quais informações extras a Shopee pede. Sem a loja conectada, o botão de carregar os campos da categoria não traz essa lista."
              >
                <Input id="shopee-category" value={categoryId} inputMode="numeric" onChange={(event) => setCategoryId(event.target.value)} />
              </Field>
              <Field
                id="shopee-weight"
                label="Peso bruto (kg)"
                required
                info="Peso com a embalagem, em quilos. A Shopee usa esse número para calcular o frete. Peso errado pode impedir a publicação."
              >
                <Input id="shopee-weight" value={weightKg} inputMode="decimal" onChange={(event) => setWeightKg(event.target.value)} />
              </Field>
              <Field
                id="shopee-length"
                label="Comprimento (cm)"
                required
                info="Comprimento da embalagem pronta para envio, em centímetros. As três medidas são obrigatórias."
              >
                <Input id="shopee-length" value={lengthCm} inputMode="decimal" onChange={(event) => setLengthCm(event.target.value)} />
              </Field>
              <Field id="shopee-width" label="Largura (cm)" required info="Largura da embalagem pronta para envio, em centímetros.">
                <Input id="shopee-width" value={widthCm} inputMode="decimal" onChange={(event) => setWidthCm(event.target.value)} />
              </Field>
              <Field id="shopee-height" label="Altura (cm)" required info="Altura da embalagem pronta para envio, em centímetros.">
                <Input id="shopee-height" value={heightCm} inputMode="decimal" onChange={(event) => setHeightCm(event.target.value)} />
              </Field>
              <Field
                id="shopee-logistic"
                label="Envio"
                hint={logistics.length === 0 ? 'Conecte a loja para listar os envios. Sem escolha, a Shopee usa o primeiro envio ativo.' : 'Canal de envio habilitado na loja.'}
                info="É a forma de envio já habilitada na loja Shopee. Se você não escolher, vale a primeira. A lista só aparece com a loja conectada."
              >
                <Select id="shopee-logistic" value={logisticId} onChange={(event) => setLogisticId(event.target.value)}>
                  <option value="">Primeiro envio habilitado</option>
                  {logistics.map((option) => (
                    <option key={option.id} value={option.id}>{option.name}</option>
                  ))}
                </Select>
              </Field>
              <ListingFee channel={channel} price={price} productId={productId} />
            </>
          ) : (
            <AmazonFields
              categoryId={categoryId}
              setCategoryId={setCategoryId}
              bullets={bullets}
              setBullets={setBullets}
              manufacturer={manufacturer}
              setManufacturer={setManufacturer}
              searchTerms={searchTerms}
              setSearchTerms={setSearchTerms}
              color={color}
              setColor={setColor}
              size={size}
              setSize={setSize}
              weightKg={weightKg}
              setWeightKg={setWeightKg}
              lengthCm={lengthCm}
              setLengthCm={setLengthCm}
              widthCm={widthCm}
              setWidthCm={setWidthCm}
              heightCm={heightCm}
              setHeightCm={setHeightCm}
            />
          )}
          <ListingPhotos images={images} onChange={setImages} />
          <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
            <Button type="button" variant="secondary" disabled={loadingFields || !categoryId.trim()} onClick={() => void loadAttributes()}>
              {loadingFields ? 'Consultando...' : 'Carregar campos da categoria'}
            </Button>
            {notice ? (
              detailFor(notice) ? <InlineAlert>{notice}</InlineAlert> : <p className="text-sm text-muted">{notice}</p>
            ) : null}
          </div>
          {fields.map((field) => (
            <Field key={field.id} id={`attr-${field.id}`} label={field.name} required={field.required} hint={field.hint ?? undefined}>
              {field.options.length > 0 ? (
                <Select
                  id={`attr-${field.id}`}
                  value={attributeValues[field.id] ?? ''}
                  onChange={(event) => setAttributeValues((current) => ({ ...current, [field.id]: event.target.value }))}
                >
                  <option value="">Selecione</option>
                  {field.options.map((option) => (
                    <option key={option.id} value={option.name}>{option.name}</option>
                  ))}
                </Select>
              ) : (
                <Input
                  id={`attr-${field.id}`}
                  value={attributeValues[field.id] ?? ''}
                  onChange={(event) => setAttributeValues((current) => ({ ...current, [field.id]: event.target.value }))}
                />
              )}
            </Field>
          ))}
        </div>
      ) : null}

      {step === 5 && channel && selected ? (
        <>
        <dl className="grid gap-3 rounded-xl bg-surface-subtle p-4 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-muted">Canal</dt>
            <dd className="font-semibold">{channel === 'MERCADO_LIVRE' ? 'Mercado Livre' : channel === 'SHOPEE' ? 'Shopee' : 'Amazon'}</dd>
          </div>
          <div>
            <dt className="text-muted">Produto</dt>
            <dd className="font-semibold">{selected.name}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-muted">Título</dt>
            <dd className="font-semibold">{title.trim()}</dd>
          </div>
          <div>
            <dt className="text-muted">Preço</dt>
            <dd className="font-semibold">{formatCurrency(parseReais(price) ?? 0)}</dd>
          </div>
          <div>
            <dt className="text-muted">Estoque disponível</dt>
            <dd className="font-semibold">{selected.availableQuantity}</dd>
          </div>
          {images[0] ? (
            <div className="sm:col-span-2">
              <dt className="text-muted">Capa na busca</dt>
              <dd>
                <ListingPreview src={listingImageSrc(images[0])} className="mt-2 h-36 w-36 rounded-xl border border-border object-cover" />
              </dd>
            </div>
          ) : null}
        </dl>
        <div className="mt-3">
          <ListingFee
            channel={channel}
            price={price}
            productId={productId}
            categoryId={categoryId}
            listingType={channel === 'MERCADO_LIVRE' ? listingType : undefined}
            shippingMode={channel === 'MERCADO_LIVRE' ? SHIPPING[shipping].mode : undefined}
            logisticType={channel === 'MERCADO_LIVRE' ? SHIPPING[shipping].logistic : undefined}
          />
        </div>
        </>
      ) : null}

      {formError ? <p className="text-sm text-danger" role="alert">{formError}</p> : null}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
        <Button
          type="button"
          variant="secondary"
          disabled={step === 0}
          onClick={() => {
            setFormError(null);
            setStep((current) => Math.max(0, current - 1));
          }}
        >
          Voltar
        </Button>
        {step < STEPS.length - 1 ? (
          <Button type="button" disabled={disabled} onClick={advance}>Avançar</Button>
        ) : (
          <Button type="button" disabled={disabled || !selected} onClick={submit}>Cadastrar</Button>
        )}
      </div>
    </section>
  );
}
