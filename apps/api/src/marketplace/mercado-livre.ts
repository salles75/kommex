import { DomainError, domainProblem } from '../common/http';
import { environment } from '../config/environment';
import { marketplaceSignal, readJson, rejected, remoteMessage } from './marketplace-http';

const LOCAL_REDIRECT = 'http://localhost:3000/marketplace/callback';

export interface MercadoLivreApp {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

export interface RemoteAttribute {
  id: string;
  value: string;
}

export type ChannelImage = { source: string } | { bytes: Uint8Array };

export interface RemoteListing {
  title: string;
  description: string;
  price: string;
  categoryId: string;
  imageUrls: string[];
  images: ChannelImage[];
  units: number;
  paused: boolean;
  condition: 'NEW' | 'USED';
  sku: string;
  brand: string | null;
  gtin: string | null;
  listingType: 'gold_special' | 'gold_pro' | 'free';
  warrantyType: 'NONE' | 'SELLER' | 'FACTORY' | null;
  warrantyDays: number | null;
  attributes: RemoteAttribute[];
}

export interface MarketplaceToken {
  accessToken: string;
  refreshToken: string;
  expiresAt: Date;
}

export interface MercadoLivreSeller extends MarketplaceToken {
  externalSellerId: string;
  sellerName: string | null;
}

export function mercadoLivreAppFromEnvironment(): MercadoLivreApp | null {
  const env = environment();
  if (!env.MERCADO_LIVRE_CLIENT_ID || !env.MERCADO_LIVRE_CLIENT_SECRET) return null;
  return {
    clientId: env.MERCADO_LIVRE_CLIENT_ID,
    clientSecret: env.MERCADO_LIVRE_CLIENT_SECRET,
    redirectUri: env.MERCADO_LIVRE_REDIRECT_URI ?? LOCAL_REDIRECT,
  };
}

export function mercadoLivreAuthUrl(state: string, config: MercadoLivreApp): string {
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    state,
  });
  return `https://auth.mercadolivre.com.br/authorization?${params.toString()}`;
}

async function tokenRequest(config: MercadoLivreApp, body: URLSearchParams): Promise<Record<string, unknown>> {
  const response = await fetch('https://api.mercadolibre.com/oauth/token', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
    signal: marketplaceSignal(),
  });
  const payload = await readJson(response);
  if (!response.ok) rejected('Mercado Livre', remoteMessage(payload, 'falha ao autorizar'));
  return payload;
}

function readToken(payload: Record<string, unknown>): MarketplaceToken {
  const accessToken = typeof payload.access_token === 'string' ? payload.access_token : '';
  const refreshToken = typeof payload.refresh_token === 'string' ? payload.refresh_token : '';
  const expiresIn = typeof payload.expires_in === 'number' ? payload.expires_in : 3600;
  if (!accessToken || !refreshToken) {
    rejected('Mercado Livre', 'a autorização não devolveu o acesso da conta');
  }
  return {
    accessToken,
    refreshToken,
    expiresAt: new Date(Date.now() + expiresIn * 1000),
  };
}

export async function exchangeMercadoLivreCode(code: string, config: MercadoLivreApp): Promise<MercadoLivreSeller> {
  const payload = await tokenRequest(
    config,
    new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: config.clientId,
      client_secret: config.clientSecret,
      code,
      redirect_uri: config.redirectUri,
    }),
  );
  const token = readToken(payload);
  const profile = await mlJson(token.accessToken, '/users/me');
  const sellerId = profile.id;
  if (typeof sellerId !== 'number' && typeof sellerId !== 'string') {
    rejected('Mercado Livre', 'a conta autorizada não tem identificação');
  }
  const nickname = typeof profile.nickname === 'string' ? profile.nickname : null;
  return {
    ...token,
    externalSellerId: String(sellerId),
    sellerName: nickname,
  };
}

export async function refreshMercadoLivreToken(
  refreshToken: string,
  config: MercadoLivreApp,
): Promise<MarketplaceToken> {
  const payload = await tokenRequest(
    config,
    new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: config.clientId,
      client_secret: config.clientSecret,
      refresh_token: refreshToken,
    }),
  );
  return readToken(payload);
}

async function mlJson(
  token: string,
  path: string,
  init?: { method?: string; body?: string },
): Promise<Record<string, unknown>> {
  const response = await fetch(`https://api.mercadolibre.com${path}`, {
    method: init?.method ?? 'GET',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: init?.body,
    signal: marketplaceSignal(),
  });
  const payload = await readJson(response);
  if (!response.ok) {
    throw domainProblem(
      'MARKETPLACE_REJECTED',
      `Mercado Livre recusou a operação: ${remoteMessage(payload, `resposta ${response.status}`)}`.slice(0, 400),
      response.status,
    );
  }
  return payload;
}

const WARRANTY_NAMES = {
  NONE: 'Sem garantia',
  SELLER: 'Garantia do vendedor',
  FACTORY: 'Garantia de fábrica',
} as const;

async function uploadMercadoLivrePicture(token: string, bytes: Uint8Array): Promise<string> {
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(bytes)], { type: 'image/jpeg' }), 'product.jpg');
  const response = await fetch('https://api.mercadolibre.com/pictures/items/upload', {
    method: 'POST',
    headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
    body: form,
    signal: marketplaceSignal(),
  });
  const payload = await readJson(response);
  if (!response.ok) {
    throw domainProblem(
      'MARKETPLACE_REJECTED',
      `Mercado Livre recusou a foto: ${remoteMessage(payload, `resposta ${response.status}`)}`.slice(0, 400),
      response.status,
    );
  }
  if (typeof payload.id !== 'string' || !payload.id) rejected('Mercado Livre', 'a foto não foi aceita');
  return payload.id;
}

async function listingPictures(
  token: string,
  images: ChannelImage[],
): Promise<Array<{ source: string } | { id: string }>> {
  const pictures: Array<{ source: string } | { id: string }> = [];
  for (const image of images) {
    pictures.push('source' in image ? { source: image.source } : { id: await uploadMercadoLivrePicture(token, image.bytes) });
  }
  return pictures;
}

function mercadoLivreBody(
  input: RemoteListing,
  includeType: boolean,
  pictures: Array<{ source: string } | { id: string }>,
): Record<string, unknown> {
  const attributes = [
    ...(input.brand ? [{ id: 'BRAND', value_name: input.brand }] : []),
    ...(input.gtin ? [{ id: 'GTIN', value_name: input.gtin }] : []),
    ...input.attributes
      .filter((attribute) => attribute.value.trim() && attribute.id !== 'BRAND' && attribute.id !== 'GTIN')
      .map((attribute) => ({ id: attribute.id, value_name: attribute.value.trim() })),
  ];
  const saleTerms = input.warrantyType
    ? [
        { id: 'WARRANTY_TYPE', value_name: WARRANTY_NAMES[input.warrantyType] },
        ...(input.warrantyType !== 'NONE' && input.warrantyDays
          ? [{ id: 'WARRANTY_TIME', value_name: `${input.warrantyDays} dias` }]
          : []),
      ]
    : undefined;
  return {
    title: input.title,
    category_id: input.categoryId,
    price: Number(input.price),
    currency_id: 'BRL',
    available_quantity: input.units,
    buying_mode: 'buy_it_now',
    ...(includeType ? { listing_type_id: input.listingType } : {}),
    condition: input.condition === 'USED' ? 'used' : 'new',
    pictures,
    seller_custom_field: input.sku,
    ...(attributes.length > 0 ? { attributes } : {}),
    ...(saleTerms ? { sale_terms: saleTerms } : {}),
    status: input.paused ? 'paused' : 'active',
  };
}

export async function createMercadoLivreItem(token: string, input: RemoteListing): Promise<string> {
  const payload = await mlJson(token, '/items', {
    method: 'POST',
    body: JSON.stringify(mercadoLivreBody(input, true, await listingPictures(token, input.images))),
  });
  if (typeof payload.id !== 'string' && typeof payload.id !== 'number') {
    rejected('Mercado Livre', 'o anúncio foi aceito sem código');
  }
  return String(payload.id);
}

export async function updateMercadoLivreItem(token: string, itemId: string, input: RemoteListing): Promise<void> {
  const { category_id: _category, listing_type_id: _type, ...body } = mercadoLivreBody(
    input,
    false,
    await listingPictures(token, input.images),
  );
  await mlJson(token, `/items/${encodeURIComponent(itemId)}`, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}

export interface MercadoLivreAttributeField {
  id: string;
  name: string;
  required: boolean;
  hint: string | null;
  valueType: 'text' | 'number' | 'list';
  options: Array<{ id: string; name: string }>;
}

export async function mercadoLivreCategoryFields(categoryId: string): Promise<MercadoLivreAttributeField[]> {
  const response = await fetch(
    `https://api.mercadolibre.com/categories/${encodeURIComponent(categoryId)}/attributes`,
    { headers: { Accept: 'application/json' }, signal: marketplaceSignal() },
  );
  const parsed: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const payload = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
    rejected('Mercado Livre', remoteMessage(payload, 'categoria não encontrada'));
  }
  const rows = Array.isArray(parsed) ? parsed : [];
  return rows.flatMap((row) => {
    if (!row || typeof row !== 'object') return [];
    const item = row as Record<string, unknown>;
    const tags = item.tags && typeof item.tags === 'object' ? (item.tags as Record<string, unknown>) : {};
    const required = tags.required === true || tags.catalog_required === true || tags.new_required === true;
    if (!required || tags.hidden === true || tags.read_only === true) return [];
    const id = typeof item.id === 'string' ? item.id : '';
    const name = typeof item.name === 'string' ? item.name : id;
    if (!id || id === 'BRAND' || id === 'GTIN') return [];
    const valueType = item.value_type === 'number' || item.value_type === 'number_unit' ? 'number' : item.value_type === 'list' || item.value_type === 'boolean' ? 'list' : 'text';
    const options = Array.isArray(item.values)
      ? item.values.flatMap((option) => {
          if (!option || typeof option !== 'object') return [];
          const value = option as Record<string, unknown>;
          const optionId = typeof value.id === 'string' ? value.id : typeof value.name === 'string' ? value.name : '';
          const optionName = typeof value.name === 'string' ? value.name : optionId;
          return optionId ? [{ id: optionId, name: optionName }] : [];
        })
      : item.value_type === 'boolean'
        ? [
            { id: 'Sim', name: 'Sim' },
            { id: 'Não', name: 'Não' },
          ]
        : [];
    const hint = typeof item.tooltip === 'string' ? item.tooltip : typeof item.hint === 'string' ? item.hint : null;
    return [{ id, name, required: true, hint, valueType, options }];
  });
}

export async function updateMercadoLivreStock(token: string, itemId: string, units: number): Promise<void> {
  await mlJson(token, `/items/${encodeURIComponent(itemId)}`, {
    method: 'PUT',
    body: JSON.stringify({ available_quantity: units }),
  });
}

export async function updateMercadoLivreStatus(
  token: string,
  itemId: string,
  paused: boolean,
): Promise<void> {
  await mlJson(token, `/items/${encodeURIComponent(itemId)}`, {
    method: 'PUT',
    body: JSON.stringify({ status: paused ? 'paused' : 'active' }),
  });
}

export async function mercadoLivreListingPrices(input: {
  token: string | null;
  price: string;
  categoryId?: string;
  listingType?: string;
  shippingMode?: string;
  logisticType?: string;
}): Promise<unknown> {
  const params = new URLSearchParams({
    price: input.price.replace(',', '.'),
    currency_id: 'BRL',
  });
  if (input.categoryId) params.set('category_id', input.categoryId);
  if (input.listingType) params.set('listing_type_id', input.listingType);
  if (input.shippingMode) params.set('shipping_mode', input.shippingMode);
  if (input.logisticType) params.set('logistic_type', input.logisticType);
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (input.token) headers.Authorization = `Bearer ${input.token}`;
  const response = await fetch(`https://api.mercadolibre.com/sites/MLB/listing_prices?${params.toString()}`, {
    headers,
    signal: marketplaceSignal(),
  });
  const parsed: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const payload = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
    rejected('Mercado Livre', remoteMessage(payload, `resposta ${response.status}`));
  }
  return parsed;
}

export async function listMercadoLivreOrders(token: string, sellerId: string): Promise<Array<{
  externalId: string;
  buyerName: string;
  lines: Array<{ sku: string; quantity: number; unitPrice: number }>;
}>> {
  const payload = await mlJson(
    token,
    `/orders/search?seller=${encodeURIComponent(sellerId)}&order.status=paid&sort=date_desc&limit=20`,
  );
  const results = Array.isArray(payload.results) ? payload.results : [];
  return results.flatMap((item) => {
    if (!item || typeof item !== 'object') return [];
    const order = item as Record<string, unknown>;
    const externalId = order.id == null ? '' : String(order.id);
    if (!externalId) return [];
    const buyer = order.buyer && typeof order.buyer === 'object' ? (order.buyer as Record<string, unknown>) : {};
    const buyerName = typeof buyer.nickname === 'string' && buyer.nickname.trim() ? buyer.nickname.trim() : 'Comprador Mercado Livre';
    const rows = Array.isArray(order.order_items) ? order.order_items : [];
    const lines = rows.flatMap((row) => {
      if (!row || typeof row !== 'object') return [];
      const line = row as Record<string, unknown>;
      const product = line.item && typeof line.item === 'object' ? (line.item as Record<string, unknown>) : {};
      const sku = typeof product.seller_sku === 'string' ? product.seller_sku.trim() : '';
      const quantity = typeof line.quantity === 'number' ? line.quantity : Number(line.quantity);
      const unitPrice = typeof line.unit_price === 'number' ? line.unit_price : Number(line.unit_price);
      if (!sku || !Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(unitPrice)) return [];
      return [{ sku, quantity, unitPrice }];
    });
    return lines.length > 0 ? [{ externalId, buyerName, lines }] : [];
  });
}

export async function writeMercadoLivreDescription(
  token: string,
  itemId: string,
  description: string,
): Promise<void> {
  const path = `/items/${encodeURIComponent(itemId)}/description`;
  const body = JSON.stringify({ plain_text: description });
  try {
    await mlJson(token, path, { method: 'PUT', body });
  } catch (error) {
    if (error instanceof DomainError && (error.status === 404 || error.status === 400)) {
      await mlJson(token, path, { method: 'POST', body });
      return;
    }
    throw error;
  }
}
