'use client';

import type {
  ListingAttribute,
  MarketplaceAttributeField,
  MarketplaceAttributeResult,
  MarketplaceChannel,
  MarketplaceListingView,
  MarketplaceLogisticOption,
  MarketplaceProductView,
} from '@kommex/contracts';
import { useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import { InlineAlert } from '@/components/ui/feedback';
import { Field, Input, Select, Textarea } from '@/components/ui/fields';
import { apiFetch } from '@/lib/api';
import { isListingImage } from '@/lib/listing-photo';

import { AmazonFields, amazonExtraAttributes } from './amazon-fields';
import { ListingFee, parseReais, reaisFromAmount, reaisFromTyping } from './listing-fee';
import { ListingPhotos } from './listing-photos';
import { describeFailure, detailFor } from '@/lib/failure';

const CHANNELS: Record<MarketplaceChannel, string> = {
  MERCADO_LIVRE: 'Mercado Livre',
  SHOPEE: 'Shopee',
  AMAZON: 'Amazon',
};

const LISTING_TYPE_HINT = {
  gold_special: 'Tarifa menor e menos destaque. Sem parcelamento sem juros por sua conta.',
  gold_pro: 'Mais destaque e parcelamento sem juros. A tarifa de venda é maior.',
  free: 'Sem tarifa de venda, com cota limitada e a menor exposição.',
} as const;

export type ListingDraft = {
  productId: string;
  channel: MarketplaceChannel;
  categoryId: string;
  title: string;
  description: string;
  price: number;
  condition: 'NEW' | 'USED';
  brand?: string;
  gtin?: string;
  imageUrls: string[];
  weightKg?: number;
  packageLengthCm?: number;
  packageWidthCm?: number;
  packageHeightCm?: number;
  listingType?: 'gold_special' | 'gold_pro' | 'free';
  warrantyType?: 'NONE' | 'SELLER' | 'FACTORY';
  warrantyDays?: number;
  logisticId?: number;
  attributes?: ListingAttribute[];
};

function parseDecimal(value: string): number | null {
  const normalized = value.trim().replace(/\s/g, '').replace(',', '.');
  if (!normalized) return null;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

function textValue(value: string | null | undefined): string {
  return value ?? '';
}

export function ListingForm({
  products,
  product,
  listing,
  disabled,
  onSubmit,
}: {
  products: MarketplaceProductView[];
  product?: MarketplaceProductView;
  listing?: MarketplaceListingView;
  disabled: boolean;
  onSubmit: (draft: ListingDraft) => void;
}): React.ReactNode {
  const editing = Boolean(listing);
  const initialProduct = product ?? products[0];
  const [productId, setProductId] = useState(initialProduct?.id ?? '');
  const [channel, setChannel] = useState<MarketplaceChannel>(listing?.channel ?? 'MERCADO_LIVRE');
  const selected = products.find((item) => item.id === productId) ?? initialProduct;
  const [title, setTitle] = useState(listing?.title || selected?.name || '');
  const [description, setDescription] = useState(listing?.description || selected?.description || '');
  const [price, setPrice] = useState(reaisFromAmount(listing?.price || selected?.price || ''));
  const [condition, setCondition] = useState<'NEW' | 'USED'>(listing?.condition ?? 'NEW');
  const [brand, setBrand] = useState(textValue(listing?.brand ?? selected?.brand));
  const [gtin, setGtin] = useState(textValue(listing?.gtin ?? selected?.barcode));
  const [categoryId, setCategoryId] = useState(listing?.categoryId ?? '');
  const [images, setImages] = useState<string[]>(listing?.imageUrls ?? []);
  const [weightKg, setWeightKg] = useState(textValue(listing?.weightKg ?? selected?.grossWeight));
  const [lengthCm, setLengthCm] = useState(textValue(listing?.packageLengthCm ?? selected?.dimensionsLength));
  const [widthCm, setWidthCm] = useState(textValue(listing?.packageWidthCm ?? selected?.dimensionsWidth));
  const [heightCm, setHeightCm] = useState(textValue(listing?.packageHeightCm ?? selected?.dimensionsHeight));
  const [listingType, setListingType] = useState<'gold_special' | 'gold_pro' | 'free'>(listing?.listingType ?? 'gold_special');
  const [warrantyType, setWarrantyType] = useState<'NONE' | 'SELLER' | 'FACTORY'>(listing?.warrantyType ?? 'NONE');
  const [warrantyDays, setWarrantyDays] = useState(listing?.warrantyDays != null ? String(listing.warrantyDays) : '');
  const [logisticId, setLogisticId] = useState(listing?.logisticId != null ? String(listing.logisticId) : '');
  const [logistics, setLogistics] = useState<MarketplaceLogisticOption[]>([]);
  const [fields, setFields] = useState<MarketplaceAttributeField[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [attributeValues, setAttributeValues] = useState<Record<string, string>>(() =>
    Object.fromEntries((listing?.attributes ?? []).map((attribute) => [attribute.id, attribute.value])),
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [loadingFields, setLoadingFields] = useState(false);
  const [bullets, setBullets] = useState(
    (listing?.attributes ?? [])
      .filter((attribute) => attribute.id === 'bullet_point')
      .map((attribute) => attribute.value)
      .join('\n'),
  );
  const [manufacturer, setManufacturer] = useState(
    listing?.attributes.find((attribute) => attribute.id === 'manufacturer')?.value ?? '',
  );
  const [searchTerms, setSearchTerms] = useState(
    listing?.attributes.find((attribute) => attribute.id === 'generic_keyword')?.value ?? '',
  );
  const [color, setColor] = useState(listing?.attributes.find((attribute) => attribute.id === 'color')?.value ?? '');
  const [size, setSize] = useState(listing?.attributes.find((attribute) => attribute.id === 'size')?.value ?? '');
  const titleMax = channel === 'MERCADO_LIVRE' ? 60 : channel === 'SHOPEE' ? 120 : 200;
  const fieldId = (name: string) => `${listing?.id ?? 'new'}-${name}`;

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

  function applyProduct(nextId: string) {
    setProductId(nextId);
    if (editing) return;
    const next = products.find((item) => item.id === nextId);
    if (!next) return;
    setTitle(next.name);
    setDescription(next.description ?? '');
    setPrice(reaisFromAmount(next.price));
    setBrand(next.brand ?? '');
    setGtin(next.barcode ?? '');
    setWeightKg(next.grossWeight ?? '');
    setLengthCm(next.dimensionsLength ?? '');
    setWidthCm(next.dimensionsWidth ?? '');
    setHeightCm(next.dimensionsHeight ?? '');
  }

  async function loadAttributes() {
    const category = categoryId.trim();
    if (!category) {
      setNotice('Informe a categoria para carregar os campos obrigatórios.');
      return;
    }
    setLoadingFields(true);
    setNotice(null);
    try {
      const params = new URLSearchParams({ channel, categoryId: category });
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

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    const imageUrls = images.map((image) => image.trim()).filter(Boolean);
    const parsedPrice = parseReais(price);
    const parsedWeight = weightKg.trim() ? parseDecimal(weightKg) : null;
    const parsedLength = lengthCm.trim() ? parseDecimal(lengthCm) : null;
    const parsedWidth = widthCm.trim() ? parseDecimal(widthCm) : null;
    const parsedHeight = heightCm.trim() ? parseDecimal(heightCm) : null;
    const parsedDays = warrantyDays.trim() ? parseDecimal(warrantyDays) : null;
    if (!selected) {
      setFormError('Cadastre um produto com controle de estoque antes de anunciar.');
      return;
    }
    if (title.trim().length < 20 || title.trim().length > titleMax) {
      setFormError(`O título precisa ter entre 20 e ${titleMax} caracteres.`);
      return;
    }
    if (description.trim().length < 20) {
      setFormError('A descrição precisa ter pelo menos 20 caracteres.');
      return;
    }
    if (parsedPrice == null || parsedPrice <= 0) {
      setFormError('Informe o preço do anúncio, maior que zero.');
      return;
    }
    if (imageUrls.length === 0 || imageUrls.some((image) => !isListingImage(image))) {
      setFormError('Adicione pelo menos uma foto. A primeira é a capa.');
      return;
    }
    if (channel === 'SHOPEE') {
      if (!/^\d+$/.test(categoryId.trim())) {
        setFormError('A categoria da Shopee é o número da categoria.');
        return;
      }
      if (parsedWeight == null || parsedLength == null || parsedWidth == null || parsedHeight == null) {
        setFormError('A Shopee exige peso em quilos e as três medidas da embalagem, em centímetros.');
        return;
      }
    }
    if (channel === 'MERCADO_LIVRE' && warrantyType !== 'NONE' && (parsedDays == null || parsedDays < 1)) {
      setFormError('Informe os dias da garantia.');
      return;
    }
    if (channel === 'AMAZON') {
      if (!/^[A-Za-z0-9_]{2,80}$/.test(categoryId.trim())) {
        setFormError('O tipo de produto da Amazon usa letras, números e sublinhado. Exemplo: LUGGAGE.');
        return;
      }
      if (!brand.trim()) {
        setFormError('A Amazon exige a marca.');
        return;
      }
      if (!/^\d{8,14}$/.test(gtin.trim())) {
        setFormError('A Amazon exige o EAN, com 8 a 14 dígitos.');
        return;
      }
      if (imageUrls.some((image) => !image.startsWith('https://'))) {
        setFormError('A Amazon exige foto em endereço https público. O envio interno do Kommex não serve neste canal.');
        return;
      }
    }
    const missing = fields.find((field) => field.required && !attributeValues[field.id]?.trim());
    if (missing) {
      setFormError(`Preencha o campo obrigatório: ${missing.name}.`);
      return;
    }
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
      imageUrls,
      weightKg: channel === 'MERCADO_LIVRE' ? undefined : parsedWeight ?? undefined,
      packageLengthCm: channel === 'MERCADO_LIVRE' ? undefined : parsedLength ?? undefined,
      packageWidthCm: channel === 'MERCADO_LIVRE' ? undefined : parsedWidth ?? undefined,
      packageHeightCm: channel === 'MERCADO_LIVRE' ? undefined : parsedHeight ?? undefined,
      listingType: channel === 'MERCADO_LIVRE' ? listingType : undefined,
      warrantyType: channel === 'MERCADO_LIVRE' ? warrantyType : undefined,
      warrantyDays: channel === 'MERCADO_LIVRE' && warrantyType !== 'NONE' && parsedDays != null ? parsedDays : undefined,
      logisticId: channel === 'SHOPEE' && logisticId ? Number(logisticId) : undefined,
      attributes: [
        ...fields
          .map((field) => ({ id: field.id, value: (attributeValues[field.id] ?? '').trim() }))
          .filter((attribute) => attribute.value),
        ...(channel === 'AMAZON' ? amazonExtraAttributes({ bullets, manufacturer, searchTerms, color, size }) : []),
      ],
    });
  }

  return (
    <form className="grid gap-3 sm:grid-cols-2" onSubmit={submit}>
      <div className="sm:col-span-2">
        <h2 className="text-base font-semibold">{editing ? 'Editar anúncio' : 'Publicar anúncio'}</h2>
        <p className="mt-1 text-sm text-muted">
          O preço, o título e a descrição deste anúncio ficam salvos nele. O estoque continua vindo do Kommex e não é digitado aqui.
        </p>
      </div>
      <Field
        id={fieldId('product')}
        label="Produto"
        required
        info="O anúncio fica ligado a este cadastro. A quantidade enviada é o estoque disponível dele, não um número digitado aqui."
      >
        <Select
          id={fieldId('product')}
          value={productId}
          disabled={editing || products.length === 0}
          onChange={(event) => applyProduct(event.target.value)}
        >
          {products.map((item) => (
            <option key={item.id} value={item.id}>
              {item.sku} · {item.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field
        id={fieldId('channel')}
        label="Canal"
        required
        info="Cada canal pede dados diferentes. Trocar o canal mostra só o que aquele marketplace exige. O preço e o texto podem ser diferentes em cada um."
      >
        <Select
          id={fieldId('channel')}
          value={channel}
          disabled={editing}
          onChange={(event) => {
            setChannel(event.target.value as MarketplaceChannel);
            setFields([]);
            setNotice(null);
          }}
        >
          <option value="MERCADO_LIVRE">Mercado Livre</option>
          <option value="SHOPEE">Shopee</option>
          <option value="AMAZON">Amazon</option>
        </Select>
      </Field>
      <Field
        id={fieldId('title')}
        label="Título do anúncio"
        required
        hint={`${title.trim().length} de ${titleMax} caracteres. ${CHANNELS[channel]} exige de 20 a ${titleMax}.`}
        info="É o nome que o comprador vê na busca. O Mercado Livre aceita de 20 a 60 caracteres. A Shopee aceita de 20 a 120. A Amazon aceita de 20 a 200. Abaixo ou acima disso, o canal recusa o anúncio."
      >
        <Input id={fieldId('title')} value={title} maxLength={titleMax} required onChange={(event) => setTitle(event.target.value)} />
      </Field>
      <Field
        id={fieldId('price')}
        label="Preço do anúncio"
        required
        hint="Valor que o comprador vê neste canal."
        info="Este preço vale só para este anúncio. A tarifa mostrada abaixo vem do canal: no Mercado Livre, da categoria, do tipo e do envio; na Shopee, da faixa de preço publicada para vendedor CNPJ."
      >
        <Input
          id={fieldId('price')}
          value={price}
          inputMode="numeric"
          placeholder="R$ 0,00"
          required
          onChange={(event) => setPrice(reaisFromTyping(event.target.value))}
        />
      </Field>
      <ListingFee
        channel={channel}
        price={price}
        productId={productId}
        categoryId={categoryId}
        listingType={channel === 'MERCADO_LIVRE' ? listingType : undefined}
        shippingMode={channel === 'MERCADO_LIVRE' ? 'me2' : undefined}
        logisticType={channel === 'MERCADO_LIVRE' ? 'drop_off' : undefined}
      />
      <div className="sm:col-span-2">
        <Field
          id={fieldId('description')}
          label="Descrição"
          required
          hint={`${description.trim().length} de 3000 caracteres. Mínimo 20.`}
          info="Texto que o comprador lê no anúncio. Precisa ter pelo menos 20 caracteres. Os atributos obrigatórios da categoria continuam sendo campos à parte."
        >
          <Textarea
            id={fieldId('description')}
            value={description}
            required
            maxLength={3000}
            onChange={(event) => setDescription(event.target.value)}
          />
        </Field>
      </div>
      <Field
        id={fieldId('condition')}
        label="Condição"
        required
        info="Novo é produto sem uso. Usado muda a expectativa de preço e algumas categorias do marketplace não aceitam. O anúncio precisa corresponder ao estado real do item."
      >
        <Select id={fieldId('condition')} value={condition} onChange={(event) => setCondition(event.target.value as 'NEW' | 'USED')}>
          <option value="NEW">Novo</option>
          <option value="USED">Usado</option>
        </Select>
      </Field>
      <Field
        id={fieldId('stock')}
        label="Estoque disponível"
        hint="Somente leitura. Vem do saldo do Kommex."
        info="É o saldo menos as reservas, somado na empresa. Não se edita neste formulário. Venda, reserva e recebimento atualizam o anúncio depois."
      >
        <Input id={fieldId('stock')} readOnly value={selected ? String(selected.availableQuantity) : '0'} />
      </Field>
      <Field
        id={fieldId('brand')}
        label="Marca"
        required={channel === 'AMAZON'}
        hint={channel === 'AMAZON' ? 'Obrigatório na Amazon.' : 'Opcional. Se ficar vazio, o anúncio segue sem marca.'}
        info="Se ficar vazio, o anúncio segue sem marca. Algumas categorias exigem a marca de outro jeito, no campo que aparece depois de carregar a categoria."
      >
        <Input id={fieldId('brand')} value={brand} maxLength={120} onChange={(event) => setBrand(event.target.value)} />
      </Field>
      <Field
        id={fieldId('gtin')}
        label="Código de barras (GTIN)"
        required={channel === 'AMAZON'}
        hint={channel === 'AMAZON' ? 'Obrigatório na Amazon: EAN de 8 a 14 dígitos.' : 'EAN ou GTIN, quando o produto tiver.'}
        info="EAN ou GTIN impresso na embalagem. O marketplace usa para achar o produto no catálogo. Sem código, deixe em branco."
      >
        <Input id={fieldId('gtin')} value={gtin} maxLength={20} onChange={(event) => setGtin(event.target.value)} />
      </Field>
      <ListingPhotos images={images} onChange={setImages} />
      {channel === 'MERCADO_LIVRE' ? (
        <>
          <Field
            id="ml-category"
            label="Categoria do Mercado Livre"
            required
            hint="Código da categoria, por exemplo MLB1055."
            info="Categoria é o departamento do anúncio no Mercado Livre, como televisão ou alimento. O código começa com MLB e uns números, por exemplo MLB1055. Esse código define quais informações extras o anúncio pede e qual taxa o Mercado Livre cobra nessa seção. O Kommex não calcula essa taxa. Você copia o código na página da categoria, dentro do Mercado Livre."
          >
            <Input id="ml-category" value={categoryId} maxLength={40} required onChange={(event) => setCategoryId(event.target.value)} />
          </Field>
          <Field
            id="ml-type"
            label="Tipo de anúncio"
            required
            hint={LISTING_TYPE_HINT[listingType]}
            info={
              <span className="block space-y-2">
                <span className="block">
                  <strong className="font-semibold text-foreground">Clássico.</strong> Tarifa de venda menor e menos destaque na busca. Você não oferece parcelamento sem juros. Em produto mais caro, isso pode vender menos. É a escolha quando a margem não comporta a tarifa do Premium.
                </span>
                <span className="block">
                  <strong className="font-semibold text-foreground">Premium.</strong> Tarifa de venda maior, porque inclui o custo do parcelamento sem juros. Em troca, o anúncio ganha mais exposição e o comprador parcela. A margem fica menor.
                </span>
                <span className="block">
                  <strong className="font-semibold text-foreground">Grátis.</strong> Sem tarifa de venda, mas a cota é limitada e a exposição é a menor. A categoria ou a conta podem não liberar esse tipo. Você perde destaque.
                </span>
                <span className="block">Clássico usa 14% e Premium usa 19%. Com a conta conectada, esse percentual é trocado pelo valor da categoria.</span>
              </span>
            }
          >
            <Select id="ml-type" value={listingType} onChange={(event) => setListingType(event.target.value as typeof listingType)}>
              <option value="gold_special">Clássico</option>
              <option value="gold_pro">Premium</option>
              <option value="free">Grátis</option>
            </Select>
          </Field>
          <Field
            id="ml-warranty"
            label="Garantia"
            info="Sem garantia deixa isso explícito no anúncio e pode reduzir a confiança. Garantia do vendedor significa que você responde pelo prazo. Garantia de fábrica usa o prazo do fabricante, e o número de dias precisa ser o da fábrica."
          >
            <Select
              id="ml-warranty"
              value={warrantyType}
              onChange={(event) => setWarrantyType(event.target.value as typeof warrantyType)}
            >
              <option value="NONE">Sem garantia</option>
              <option value="SELLER">Garantia do vendedor</option>
              <option value="FACTORY">Garantia de fábrica</option>
            </Select>
          </Field>
          <Field
            id="ml-days"
            label="Dias de garantia"
            hint="Obrigatório quando houver garantia."
            info="Prazo que aparece no anúncio. Fica obrigatório quando a garantia é do vendedor ou de fábrica. Com sem garantia, este campo não é enviado."
          >
            <Input
              id="ml-days"
              inputMode="numeric"
              value={warrantyDays}
              disabled={warrantyType === 'NONE'}
              onChange={(event) => setWarrantyDays(event.target.value)}
            />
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
            <Input id="shopee-category" value={categoryId} inputMode="numeric" required onChange={(event) => setCategoryId(event.target.value)} />
          </Field>
          <Field
            id="shopee-weight"
            label="Peso bruto (kg)"
            required
            info="Peso com a embalagem, em quilos. A Shopee usa esse valor no frete. Peso errado pode impedir a publicação ou gerar frete incorreto."
          >
            <Input id="shopee-weight" value={weightKg} inputMode="decimal" required onChange={(event) => setWeightKg(event.target.value)} />
          </Field>
          <Field
            id="shopee-length"
            label="Comprimento da embalagem (cm)"
            required
            hint="Confira a unidade. O cadastro do produto não declara se a medida já está em centímetros."
            info="Medida da embalagem pronta para envio, em centímetros. As três medidas são obrigatórias. Confira se o número do cadastro já está em centímetros antes de publicar."
          >
            <Input id="shopee-length" value={lengthCm} inputMode="decimal" required onChange={(event) => setLengthCm(event.target.value)} />
          </Field>
          <Field
            id="shopee-width"
            label="Largura da embalagem (cm)"
            required
            info="Largura da embalagem pronta para envio, em centímetros."
          >
            <Input id="shopee-width" value={widthCm} inputMode="decimal" required onChange={(event) => setWidthCm(event.target.value)} />
          </Field>
          <Field
            id="shopee-height"
            label="Altura da embalagem (cm)"
            required
            info="Altura da embalagem pronta para envio, em centímetros."
          >
            <Input id="shopee-height" value={heightCm} inputMode="decimal" required onChange={(event) => setHeightCm(event.target.value)} />
          </Field>
          <Field
            id="shopee-logistic"
            label="Envio"
            hint={
              logistics.length === 0
                ? 'Conecte a loja para listar os envios habilitados. Sem escolha, a Shopee usa o primeiro envio ativo.'
                : 'Canal de envio habilitado na loja.'
            }
            info="É o método de envio já habilitado na loja Shopee. Sem escolha, vale o primeiro envio ativo. A lista só aparece depois de conectar a loja."
          >
            <Select id="shopee-logistic" value={logisticId} onChange={(event) => setLogisticId(event.target.value)}>
              <option value="">Primeiro envio habilitado</option>
              {logistics.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name}
                </option>
              ))}
            </Select>
          </Field>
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
      {channel === 'AMAZON' ? null : (
      <>
      <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
        <Button type="button" variant="secondary" disabled={loadingFields || !categoryId.trim()} onClick={() => void loadAttributes()}>
          {loadingFields ? 'Consultando...' : 'Carregar campos da categoria'}
        </Button>
        {notice ? (
          detailFor(notice) ? <InlineAlert>{notice}</InlineAlert> : <p className="text-sm text-muted">{notice}</p>
        ) : null}
      </div>
      {fields.map((field) => (
        <Field key={field.id} id={fieldId(`attr-${field.id}`)} label={field.name} required={field.required} hint={field.hint ?? undefined}>
          {field.options.length > 0 ? (
            <Select
              id={fieldId(`attr-${field.id}`)}
              value={attributeValues[field.id] ?? ''}
              onChange={(event) => setAttributeValues((current) => ({ ...current, [field.id]: event.target.value }))}
            >
              <option value="">Selecione</option>
              {field.options.map((option) => (
                <option key={option.id} value={option.name}>
                  {option.name}
                </option>
              ))}
            </Select>
          ) : (
            <Input
              id={fieldId(`attr-${field.id}`)}
              inputMode={field.valueType === 'number' ? 'decimal' : 'text'}
              value={attributeValues[field.id] ?? ''}
              onChange={(event) => setAttributeValues((current) => ({ ...current, [field.id]: event.target.value }))}
            />
          )}
        </Field>
      ))}
      </>
      )}
      {formError ? (
        <p className="text-sm text-danger sm:col-span-2" role="alert">
          {formError}
        </p>
      ) : null}
      <div className="flex sm:col-span-2 sm:justify-end">
        <Button type="submit" disabled={disabled || products.length === 0}>
          {editing ? 'Salvar anúncio' : 'Publicar'}
        </Button>
      </div>
    </form>
  );
}
