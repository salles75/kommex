import { HttpStatus } from '@nestjs/common';

import { domainProblem } from '../common/http';
import { marketplaceSignal, readJson, remoteMessage } from './marketplace-http';

export const AMAZON_BRAZIL_MARKETPLACE = 'A2Q3Y263D00KWC';
const TOKEN_URL = 'https://api.amazon.com/auth/o2/token';
const API_HOST = 'https://sellingpartnerapi-na.amazon.com';
const CONSENT_URL = 'https://sellercentral.amazon.com.br/apps/authorize/consent';

export interface AmazonApp {
  clientId: string;
  clientSecret: string;
  applicationId: string;
  redirectUri: string;
}

export interface AmazonSeller {
  accessToken: string;
  refreshToken: string;
  expiresAt: Date;
  externalSellerId: string;
  sellerName: string | null;
}

export interface AmazonListingInput {
  sku: string;
  productType: string;
  title: string;
  description: string;
  brand: string;
  gtin: string;
  price: string;
  condition: 'NEW' | 'USED';
  imageUrl: string;
  units: number;
  bullets: string[];
  manufacturer: string | null;
  searchTerms: string | null;
  color: string | null;
  size: string | null;
  weightKg: string | null;
  packageLengthCm: string | null;
  packageWidthCm: string | null;
  packageHeightCm: string | null;
}

export interface ChannelOrderLine {
  sku: string;
  quantity: number;
  unitPrice: number;
}

export interface ChannelOrder {
  externalId: string;
  buyerName: string;
  lines: ChannelOrderLine[];
}

type AmazonValue = Record<string, unknown>;

export function amazonAuthUrl(state: string, config: AmazonApp): string {
  const url = new URL(CONSENT_URL);
  url.searchParams.set('application_id', config.applicationId);
  url.searchParams.set('state', state);
  url.searchParams.set('redirect_uri', config.redirectUri);
  return url.toString();
}

export function amazonListingAttributes(input: AmazonListingInput): Record<string, AmazonValue[]> {
  const marketplaceId = AMAZON_BRAZIL_MARKETPLACE;
  const text = (value: string): AmazonValue => ({
    value,
    language_tag: 'pt_BR',
    marketplace_id: marketplaceId,
  });
  const attributes: Record<string, AmazonValue[]> = {
    item_name: [text(input.title)],
    brand: [{ value: input.brand, marketplace_id: marketplaceId }],
    condition_type: [
      { value: input.condition === 'USED' ? 'used_like_new' : 'new_new', marketplace_id: marketplaceId },
    ],
    product_description: [text(input.description)],
    externally_assigned_product_identifier: [
      { type: 'ean', value: input.gtin, marketplace_id: marketplaceId },
    ],
    main_product_image_locator: [{ media_location: input.imageUrl, marketplace_id: marketplaceId }],
    purchasable_offer: [
      {
        marketplace_id: marketplaceId,
        currency: 'BRL',
        our_price: [{ schedule: [{ value_with_tax: Number(input.price) }] }],
      },
    ],
    fulfillment_availability: [{ fulfillment_channel_code: 'DEFAULT', quantity: input.units }],
  };
  if (input.bullets.length > 0) attributes.bullet_point = input.bullets.map((bullet) => text(bullet));
  if (input.manufacturer) attributes.manufacturer = [{ value: input.manufacturer, marketplace_id: marketplaceId }];
  if (input.searchTerms) attributes.generic_keyword = [text(input.searchTerms)];
  if (input.color) attributes.color = [{ value: input.color, marketplace_id: marketplaceId }];
  if (input.size) attributes.size = [{ value: input.size, marketplace_id: marketplaceId }];
  if (input.weightKg) {
    attributes.item_package_weight = [
      { value: Number(input.weightKg), unit: 'kilograms', marketplace_id: marketplaceId },
    ];
  }
  if (input.packageLengthCm && input.packageWidthCm && input.packageHeightCm) {
    attributes.item_package_dimensions = [
      {
        length: { value: Number(input.packageLengthCm), unit: 'centimeters' },
        width: { value: Number(input.packageWidthCm), unit: 'centimeters' },
        height: { value: Number(input.packageHeightCm), unit: 'centimeters' },
        marketplace_id: marketplaceId,
      },
    ];
  }
  return attributes;
}

export async function exchangeAmazonCode(
  code: string,
  sellerId: string,
  config: AmazonApp,
): Promise<AmazonSeller> {
  const token = await amazonToken(
    config,
    new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: config.redirectUri,
      client_id: config.clientId,
      client_secret: config.clientSecret,
    }),
  );
  return { ...token, externalSellerId: sellerId, sellerName: null };
}

export async function refreshAmazonToken(refreshToken: string, config: AmazonApp): Promise<Omit<AmazonSeller, 'externalSellerId' | 'sellerName'>> {
  return amazonToken(
    config,
    new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      client_id: config.clientId,
      client_secret: config.clientSecret,
    }),
  );
}

export async function createAmazonListing(token: string, sellerId: string, input: AmazonListingInput): Promise<string> {
  await amazonJson(token, 'PUT', `/listings/2021-08-01/items/${encodeURIComponent(sellerId)}/${encodeURIComponent(input.sku)}`, {
    marketplaceIds: AMAZON_BRAZIL_MARKETPLACE,
    body: {
      productType: input.productType,
      requirements: 'LISTING',
      attributes: amazonListingAttributes(input),
    },
  });
  return input.sku;
}

export async function updateAmazonListing(token: string, sellerId: string, input: AmazonListingInput): Promise<void> {
  await createAmazonListing(token, sellerId, input);
}

export async function updateAmazonStock(
  token: string,
  sellerId: string,
  sku: string,
  productType: string,
  units: number,
): Promise<void> {
  await amazonJson(token, 'PATCH', `/listings/2021-08-01/items/${encodeURIComponent(sellerId)}/${encodeURIComponent(sku)}`, {
    marketplaceIds: AMAZON_BRAZIL_MARKETPLACE,
    body: {
      productType,
      patches: [
        {
          op: 'replace',
          path: '/attributes/fulfillment_availability',
          value: [{ fulfillment_channel_code: 'DEFAULT', quantity: units }],
        },
      ],
    },
  });
}

export async function listAmazonOrders(token: string): Promise<ChannelOrder[]> {
  const createdAfter = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString();
  const listed = await amazonJson(token, 'GET', '/orders/v0/orders', {
    query: {
      MarketplaceIds: AMAZON_BRAZIL_MARKETPLACE,
      CreatedAfter: createdAfter,
      OrderStatuses: 'Unshipped,PartiallyShipped,Shipped',
      MaxResultsPerPage: '20',
    },
  });
  const payload = record(listed.payload);
  const orders = Array.isArray(payload?.Orders) ? payload.Orders : [];
  const collected: ChannelOrder[] = [];
  for (const item of orders) {
    const order = record(item);
    const externalId = text(order?.AmazonOrderId);
    if (!externalId) continue;
    const buyer = text(record(order?.BuyerInfo)?.BuyerName) || text(record(order?.ShippingAddress)?.Name) || 'Comprador Amazon';
    const items = await amazonJson(token, 'GET', `/orders/v0/orders/${encodeURIComponent(externalId)}/orderItems`);
    const itemPayload = record(items.payload);
    const rows = Array.isArray(itemPayload?.OrderItems) ? itemPayload.OrderItems : [];
    const lines = rows.flatMap((row) => {
      const line = record(row);
      const sku = text(line?.SellerSKU);
      const quantity = numberValue(line?.QuantityOrdered);
      const price = numberValue(record(line?.ItemPrice)?.Amount);
      if (!sku || quantity == null || quantity <= 0 || price == null) return [];
      return [{ sku, quantity, unitPrice: quantity === 0 ? price : price / quantity }];
    });
    if (lines.length > 0) collected.push({ externalId, buyerName: buyer, lines });
  }
  return collected;
}

async function amazonToken(config: AmazonApp, body: URLSearchParams): Promise<Omit<AmazonSeller, 'externalSellerId' | 'sellerName'>> {
  const response = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
    signal: marketplaceSignal(),
  });
  const payload = await readJson(response);
  if (!response.ok) {
    throw domainProblem(
      'MARKETPLACE_REJECTED',
      `Amazon recusou a operação: ${remoteMessage(payload, `resposta ${response.status}`)}`.slice(0, 400),
      HttpStatus.CONFLICT,
    );
  }
  const accessToken = text(payload.access_token);
  const refreshToken = text(payload.refresh_token);
  const expiresIn = typeof payload.expires_in === 'number' ? payload.expires_in : 3600;
  if (!accessToken || !refreshToken) {
    throw domainProblem(
      'MARKETPLACE_REJECTED',
      'Amazon recusou a operação: a autorização não devolveu o acesso da loja.',
      HttpStatus.CONFLICT,
    );
  }
  return { accessToken, refreshToken, expiresAt: new Date(Date.now() + expiresIn * 1000) };
}

async function amazonJson(
  token: string,
  method: string,
  path: string,
  init: { query?: Record<string, string>; marketplaceIds?: string; body?: unknown } = {},
): Promise<Record<string, unknown>> {
  const url = new URL(`${API_HOST}${path}`);
  if (init.marketplaceIds) url.searchParams.set('marketplaceIds', init.marketplaceIds);
  for (const [key, value] of Object.entries(init.query ?? {})) url.searchParams.set(key, value);
  const response = await fetch(url, {
    method,
    headers: {
      Accept: 'application/json',
      'x-amz-access-token': token,
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: init.body ? JSON.stringify(init.body) : undefined,
    signal: marketplaceSignal(),
  });
  const payload = await readJson(response);
  if (!response.ok) {
    throw domainProblem(
      'MARKETPLACE_REJECTED',
      `Amazon recusou a operação: ${remoteMessage(payload, `resposta ${response.status}`)}`.slice(0, 400),
      HttpStatus.CONFLICT,
    );
  }
  const issues = Array.isArray(payload.issues) ? payload.issues : [];
  const errors = issues
    .flatMap((issue) => {
      const row = record(issue);
      return row?.severity === 'ERROR' && typeof row.message === 'string' ? [row.message] : [];
    })
    .join(' ');
  if (errors) {
    throw domainProblem('MARKETPLACE_REJECTED', `Amazon recusou a operação: ${errors}`.slice(0, 400), HttpStatus.CONFLICT);
  }
  return payload;
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function numberValue(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}
