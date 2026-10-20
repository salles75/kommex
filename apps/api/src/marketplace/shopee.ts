import { HttpStatus } from '@nestjs/common';

import { domainProblem } from '../common/http';
import { environment } from '../config/environment';
import { marketplaceSignal, readJson, rejected, remoteMessage } from './marketplace-http';
import { shopeeSign } from './marketplace-rules';

const LOCAL_REDIRECT = 'http://localhost:3000/marketplace/callback';
const DEFAULT_HOST = 'https://partner.shopeemobile.com';

export interface ShopeeApp {
  partnerId: string;
  partnerKey: string;
  redirectUri: string;
  host: string;
}

export interface ShopeeSeller {
  accessToken: string;
  refreshToken: string;
  expiresAt: Date;
  externalSellerId: string;
  sellerName: string | null;
}

export function shopeeAppFromEnvironment(): ShopeeApp | null {
  const env = environment();
  if (!env.SHOPEE_PARTNER_ID || !env.SHOPEE_PARTNER_KEY) return null;
  return {
    partnerId: env.SHOPEE_PARTNER_ID,
    partnerKey: env.SHOPEE_PARTNER_KEY,
    redirectUri: env.SHOPEE_REDIRECT_URI ?? LOCAL_REDIRECT,
    host: (env.SHOPEE_HOST ?? DEFAULT_HOST).replace(/\/$/, ''),
  };
}

function signedPath(config: ShopeeApp, path: string, access?: { token: string; shopId: string }): string {
  const timestamp = Math.floor(Date.now() / 1000);
  const base = access
    ? `${config.partnerId}${path}${timestamp}${access.token}${access.shopId}`
    : `${config.partnerId}${path}${timestamp}`;
  const params = new URLSearchParams({
    partner_id: config.partnerId,
    timestamp: String(timestamp),
    sign: shopeeSign(config.partnerKey, base),
  });
  if (access) {
    params.set('access_token', access.token);
    params.set('shop_id', access.shopId);
  }
  return `${config.host}${path}?${params.toString()}`;
}

function assertShopeeOk(payload: Record<string, unknown>): void {
  const error = typeof payload.error === 'string' ? payload.error : '';
  if (error) rejected('Shopee', remoteMessage(payload, error));
}

async function shopeeJson(
  config: ShopeeApp,
  path: string,
  init: { method?: string; body?: BodyInit; shop?: { token: string; shopId: string }; query?: Record<string, string> },
): Promise<Record<string, unknown>> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (typeof init.body === 'string') headers['Content-Type'] = 'application/json';
  const url = new URL(signedPath(config, path, init.shop));
  for (const [key, value] of Object.entries(init.query ?? {})) url.searchParams.set(key, value);
  const response = await fetch(url, {
    method: init.method ?? 'GET',
    headers,
    body: init.body,
    signal: marketplaceSignal(),
  });
  const payload = await readJson(response);
  if (!response.ok) rejected('Shopee', remoteMessage(payload, `resposta ${response.status}`));
  assertShopeeOk(payload);
  return payload;
}

function tokenBody(payload: Record<string, unknown>): Record<string, unknown> {
  const nested = payload.response;
  if (nested && typeof nested === 'object' && 'access_token' in nested) {
    return nested as Record<string, unknown>;
  }
  return payload;
}

function readToken(payload: Record<string, unknown>, shopId: string): Omit<ShopeeSeller, 'sellerName'> {
  const body = tokenBody(payload);
  const accessToken = typeof body.access_token === 'string' ? body.access_token : '';
  const refreshToken = typeof body.refresh_token === 'string' ? body.refresh_token : '';
  const expiresIn = typeof body.expire_in === 'number' ? body.expire_in : 3600;
  if (!accessToken || !refreshToken) rejected('Shopee', 'a autorização não devolveu o acesso da loja');
  return {
    accessToken,
    refreshToken,
    expiresAt: new Date(Date.now() + expiresIn * 1000),
    externalSellerId: shopId,
  };
}

export function shopeeAuthUrl(state: string, config: ShopeeApp): string {
  const redirect = new URL(config.redirectUri);
  redirect.searchParams.set('state', state);
  const path = '/api/v2/shop/auth_partner';
  const timestamp = Math.floor(Date.now() / 1000);
  const params = new URLSearchParams({
    partner_id: config.partnerId,
    timestamp: String(timestamp),
    sign: shopeeSign(config.partnerKey, `${config.partnerId}${path}${timestamp}`),
    redirect: redirect.toString(),
  });
  return `${config.host}${path}?${params.toString()}`;
}

export async function exchangeShopeeCode(config: ShopeeApp, code: string, shopId: string): Promise<ShopeeSeller> {
  const payload = await shopeeJson(config, '/api/v2/auth/token/get', {
    method: 'POST',
    body: JSON.stringify({
      code,
      shop_id: Number(shopId),
      partner_id: Number(config.partnerId),
    }),
  });
  const token = readToken(payload, shopId);
  const profile = await shopeeJson(config, '/api/v2/shop/get_shop_info', {
    shop: { token: token.accessToken, shopId },
  });
  const nested = profile.response;
  const shopName =
    typeof profile.shop_name === 'string'
      ? profile.shop_name
      : nested && typeof nested === 'object' && 'shop_name' in nested && typeof nested.shop_name === 'string'
        ? nested.shop_name
        : null;
  return { ...token, sellerName: shopName };
}

export async function refreshShopeeToken(
  config: ShopeeApp,
  refreshToken: string,
  shopId: string,
): Promise<Omit<ShopeeSeller, 'sellerName'>> {
  const payload = await shopeeJson(config, '/api/v2/auth/access_token/get', {
    method: 'POST',
    body: JSON.stringify({
      refresh_token: refreshToken,
      shop_id: Number(shopId),
      partner_id: Number(config.partnerId),
    }),
  });
  return readToken(payload, shopId);
}

async function uploadImage(config: ShopeeApp, token: string, shopId: string, image: string | Uint8Array): Promise<string> {
  let bytes: Uint8Array;
  let type = 'image/jpeg';
  if (typeof image === 'string') {
    const downloaded = await fetch(image, { signal: marketplaceSignal() });
    if (!downloaded.ok) {
      throw domainProblem(
        'MARKETPLACE_IMAGE',
        'Não foi possível baixar a imagem https do produto para enviar à Shopee.',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
    bytes = new Uint8Array(await downloaded.arrayBuffer());
    type = downloaded.headers.get('content-type')?.split(';')[0]?.trim() || 'image/jpeg';
    if (!type.startsWith('image/')) {
      throw domainProblem(
        'MARKETPLACE_IMAGE',
        'O endereço informado não devolve uma imagem.',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
  } else {
    bytes = image;
  }
  if (bytes.byteLength === 0 || bytes.byteLength > 2_000_000) {
    throw domainProblem(
      'MARKETPLACE_IMAGE',
      'A imagem da Shopee precisa ter até 2 MB.',
      HttpStatus.UNPROCESSABLE_ENTITY,
    );
  }
  const form = new FormData();
  form.append('image', new Blob([new Uint8Array(bytes)], { type }), 'product.jpg');
  const payload = await shopeeJson(config, '/api/v2/media_space/upload_image', {
    method: 'POST',
    body: form,
    shop: { token, shopId },
  });
  const response = payload.response;
  const info =
    response && typeof response === 'object' && 'image_info' in response
      ? (response as { image_info?: { image_id?: unknown } }).image_info
      : undefined;
  const imageId = info && typeof info.image_id === 'string' ? info.image_id : '';
  if (!imageId) rejected('Shopee', 'a imagem não foi aceita');
  return imageId;
}

export async function listShopeeLogistics(
  config: ShopeeApp,
  token: string,
  shopId: string,
): Promise<Array<{ id: number; name: string }>> {
  const payload = await shopeeJson(config, '/api/v2/logistics/get_channel_list', {
    shop: { token, shopId },
  });
  const response = payload.response;
  const list =
    response && typeof response === 'object' && 'logistics_channel_list' in response
      ? (response as { logistics_channel_list?: unknown }).logistics_channel_list
      : undefined;
  if (!Array.isArray(list)) return [];
  return list.flatMap((item) => {
    if (!item || typeof item !== 'object') return [];
    const channel = item as Record<string, unknown>;
    if (channel.enabled !== true || typeof channel.logistic_id !== 'number') return [];
    const name = typeof channel.logistics_channel_name === 'string' ? channel.logistics_channel_name : `Envio ${channel.logistic_id}`;
    return [{ id: channel.logistic_id, name }];
  });
}

async function resolveLogistic(config: ShopeeApp, token: string, shopId: string, preferred: number | null): Promise<number> {
  const channels = await listShopeeLogistics(config, token, shopId);
  if (preferred != null && channels.some((channel) => channel.id === preferred)) return preferred;
  const first = channels[0];
  if (!first) {
    throw domainProblem(
      'MARKETPLACE_LOGISTICS',
      'Nenhum canal de envio habilitado na Shopee.',
      HttpStatus.CONFLICT,
    );
  }
  return first.id;
}

export interface ShopeeItemInput {
  title: string;
  description: string;
  sku: string;
  categoryId: number;
  price: string;
  units: number;
  weightKg: string;
  imageUrls: Array<string | Uint8Array>;
  packageCm: { length: number; width: number; height: number } | null;
  brand: string | null;
  logisticId: number | null;
  attributes: Array<{ id: string; value: string }>;
}

function shopeeAttributeList(attributes: ShopeeItemInput['attributes']): unknown[] {
  return attributes
    .filter((attribute) => /^\d+$/.test(attribute.id) && attribute.value.trim())
    .map((attribute) => ({
      attribute_id: Number(attribute.id),
      attribute_value_list: [{ value_id: 0, original_value_name: attribute.value.trim() }],
    }));
}

export async function createShopeeItem(config: ShopeeApp, token: string, shopId: string, input: ShopeeItemInput): Promise<string> {
  const imageIds = await Promise.all(input.imageUrls.map((imageUrl) => uploadImage(config, token, shopId, imageUrl)));
  const logisticId = await resolveLogistic(config, token, shopId, input.logisticId);
  const attributes = shopeeAttributeList(input.attributes);
  const payload = await shopeeJson(config, '/api/v2/product/add_item', {
    method: 'POST',
    shop: { token, shopId },
    body: JSON.stringify({
      original_price: Number(input.price),
      description: input.description,
      item_name: input.title,
      item_sku: input.sku,
      category_id: input.categoryId,
      image: { image_id_list: imageIds },
      weight: Number(input.weightKg),
      ...(input.packageCm
        ? {
            dimension: {
              package_length: input.packageCm.length,
              package_width: input.packageCm.width,
              package_height: input.packageCm.height,
            },
          }
        : {}),
      ...(input.brand ? { brand: { brand_id: 0, original_brand_name: input.brand } } : {}),
      ...(attributes.length > 0 ? { attribute_list: attributes } : {}),
      logistic_info: [{ logistic_id: logisticId, enabled: true }],
      seller_stock: [{ stock: input.units }],
    }),
  });
  const response = payload.response;
  const itemId =
    response && typeof response === 'object' && 'item_id' in response
      ? (response as { item_id?: unknown }).item_id
      : undefined;
  if (typeof itemId !== 'number' && typeof itemId !== 'string') {
    rejected('Shopee', 'o anúncio foi aceito sem código');
  }
  return String(itemId);
}

export async function updateShopeeItem(
  config: ShopeeApp,
  token: string,
  shopId: string,
  itemId: string,
  input: ShopeeItemInput,
): Promise<void> {
  const imageIds = await Promise.all(input.imageUrls.map((imageUrl) => uploadImage(config, token, shopId, imageUrl)));
  const attributes = shopeeAttributeList(input.attributes);
  await shopeeJson(config, '/api/v2/product/update_item', {
    method: 'POST',
    shop: { token, shopId },
    body: JSON.stringify({
      item_id: Number(itemId),
      item_name: input.title,
      description: input.description,
      image: { image_id_list: imageIds },
      weight: Number(input.weightKg),
      ...(input.packageCm
        ? {
            dimension: {
              package_length: input.packageCm.length,
              package_width: input.packageCm.width,
              package_height: input.packageCm.height,
            },
          }
        : {}),
      ...(input.brand ? { brand: { brand_id: 0, original_brand_name: input.brand } } : {}),
      ...(attributes.length > 0 ? { attribute_list: attributes } : {}),
    }),
  });
  if (input.logisticId != null) {
    await shopeeJson(config, '/api/v2/product/update_item', {
      method: 'POST',
      shop: { token, shopId },
      body: JSON.stringify({
        item_id: Number(itemId),
        logistic_info: [{ logistic_id: input.logisticId, enabled: true }],
      }),
    });
  }
}

export async function updateShopeePrice(
  config: ShopeeApp,
  token: string,
  shopId: string,
  itemId: string,
  price: string,
): Promise<void> {
  await shopeeJson(config, '/api/v2/product/update_price', {
    method: 'POST',
    shop: { token, shopId },
    body: JSON.stringify({
      item_id: Number(itemId),
      price_list: [{ model_id: 0, original_price: Number(price) }],
    }),
  });
}

export async function updateShopeeStock(
  config: ShopeeApp,
  token: string,
  shopId: string,
  itemId: string,
  units: number,
): Promise<void> {
  await shopeeJson(config, '/api/v2/product/update_stock', {
    method: 'POST',
    shop: { token, shopId },
    body: JSON.stringify({
      item_id: Number(itemId),
      stock_list: [{ model_id: 0, seller_stock: [{ stock: units }] }],
    }),
  });
}

export async function shopeeCategoryFields(
  config: ShopeeApp,
  token: string,
  shopId: string,
  categoryId: number,
): Promise<Array<{ id: string; name: string; required: boolean; hint: string | null; valueType: 'text' | 'list'; options: Array<{ id: string; name: string }> }>> {
  const payload = await shopeeJson(config, '/api/v2/product/get_attribute_tree', {
    shop: { token, shopId },
    query: { category_id_list: String(categoryId), language: 'pt-BR' },
  });
  const response = payload.response;
  const list =
    response && typeof response === 'object' && 'list' in response
      ? (response as { list?: unknown }).list
      : undefined;
  const category = Array.isArray(list)
    ? list.find((item) => item && typeof item === 'object' && 'category_id' in item && Number((item as { category_id?: unknown }).category_id) === categoryId)
    : undefined;
  const attributes =
    category && typeof category === 'object' && 'attribute_tree' in category
      ? (category as { attribute_tree?: unknown }).attribute_tree
      : [];
  if (!Array.isArray(attributes)) return [];
  return attributes.flatMap((item) => {
    if (!item || typeof item !== 'object') return [];
    const attribute = item as Record<string, unknown>;
    if (attribute.mandatory !== true && attribute.is_mandatory !== true) return [];
    const id = typeof attribute.attribute_id === 'number' ? String(attribute.attribute_id) : '';
    const name = typeof attribute.name === 'string' ? attribute.name : id;
    if (!id) return [];
    const values = Array.isArray(attribute.attribute_value_list) ? attribute.attribute_value_list : [];
    const options = values.flatMap((option) => {
      if (!option || typeof option !== 'object') return [];
      const value = option as Record<string, unknown>;
      const optionName = typeof value.name === 'string' ? value.name : typeof value.original_value_name === 'string' ? value.original_value_name : '';
      return optionName ? [{ id: optionName, name: optionName }] : [];
    });
    return [{ id, name, required: true, hint: null, valueType: options.length > 0 ? 'list' as const : 'text' as const, options }];
  });
}

export async function unlistShopeeItem(
  config: ShopeeApp,
  token: string,
  shopId: string,
  itemId: string,
  unlist: boolean,
): Promise<void> {
  await shopeeJson(config, '/api/v2/product/unlist_item', {
    method: 'POST',
    shop: { token, shopId },
    body: JSON.stringify({
      item_list: [{ item_id: Number(itemId), unlist }],
    }),
  });
}
