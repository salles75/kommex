import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

import Decimal from 'decimal.js';

import { DomainError } from '../common/http';
import { money } from '../common/numeric';

export interface PublicListing {
  url: string;
  site: string;
  title: string;
  searchName: string;
  price: string | null;
}

const STORE_SUFFIX =
  /\s+[-–—:]\s+(Mercado Livre|Amazon(?:\.com(?:\.br)?)?|Shopee|Magalu|Magazine Luiza|Americanas|Kabum|Casas Bahia|Carrefour|AliExpress)\b.*$/i;
const STORE_ONLY = /^(mercado livre|mercado libre|amazon(?:\.com(?:\.br)?)?|shopee|magalu|magazine luiza)$/i;
const ACCESS_WALL = /account-verification|\/gz\/login|\/login|\/registration/i;

export function mercadoLivreItemId(url: string): string | null {
  const decoded = decodeURIComponent(url);
  return decoded.match(/item_id[:=](MLB\d+)/i)?.[1] ?? decoded.match(/\b(MLB\d{6,})\b/)?.[1] ?? null;
}

export function listingSearchName(title: string): string {
  const head = decodeText(title).split(/\s+\|\s+/)[0] ?? '';
  const name = head.replace(STORE_SUFFIX, '').trim().slice(0, 80);
  return STORE_ONLY.test(name) ? '' : name;
}

export function productPageUrl(rawUrl: string): string {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return rawUrl;
  }
  if (!/(^|\.)amazon\./i.test(url.hostname)) return rawUrl;
  const asin = url.pathname.match(/\/(?:dp|gp\/product|gp\/aw\/d)\/([A-Z0-9]{10})(?=\/|$)/i)?.[1];
  if (!asin) return rawUrl;
  return `${url.protocol}//${url.host}/dp/${asin.toUpperCase()}`;
}

export function parseListingHtml(html: string, pageUrl: string): PublicListing {
  const url = new URL(pageUrl);
  const structured = jsonLdProduct(html);
  const title =
    structured.name ||
    headingText(html) ||
    metaContent(html, 'og:title') ||
    metaContent(html, 'twitter:title') ||
    tagText(html, 'title') ||
    '';
  const price = publishedPrice(html, structured.price);
  return {
    url: url.toString(),
    site: url.hostname.replace(/^www\./i, ''),
    title: decodeText(title).slice(0, 180),
    searchName: listingSearchName(title),
    price,
  };
}

export function looksLikeListingDocument(contentType: string, body: string): boolean {
  if (/html|xml|text\/plain/i.test(contentType)) return true;
  return /^\s*</.test(body.slice(0, 200));
}

export function isListingChallenge(title: string, html: string): boolean {
  const sample = `${title}\n${html.slice(0, 4_000)}`;
  return /captcha|validateCaptcha|não é possível acessar|acesso negado|cf-browser-verification|radware|bot manager|just a moment|robot check|houve um erro|hubo un error/i.test(
    sample,
  );
}

export async function readPublicListing(rawUrl: string): Promise<PublicListing> {
  const target = productPageUrl(rawUrl);
  let blocked: DomainError | null = null;
  const fetched = await fetchListing(target).catch((error: unknown) => {
    if (error instanceof DomainError && recoverableListingError(error)) {
      blocked = error;
      return null;
    }
    throw error;
  });
  if (fetched?.price) return fetched;
  const rendered = await renderListingHtml(target).catch((error: unknown) => {
    if (error instanceof DomainError && !recoverableListingError(error)) throw error;
    return null;
  });
  if (rendered && !ACCESS_WALL.test(`${new URL(rendered.url).pathname}${new URL(rendered.url).search}`)) {
    if (!isListingChallenge('', rendered.html)) {
      const parsed = parseListingHtml(rendered.html, rendered.url);
      if (parsed.price) return parsed;
      if (!fetched?.searchName && parsed.searchName && !isListingChallenge(parsed.title, rendered.html)) return parsed;
    }
  }
  if (fetched) return fetched;
  throw blocked ?? new DomainError('A página abriu, mas não mostrou o nome nem o preço do anúncio.');
}

function recoverableListingError(error: DomainError): boolean {
  return /tela de acesso|não é uma página|não abriu|verificação|não mostrou o nome|redirecionou/i.test(error.message);
}

async function renderListingHtml(rawUrl: string): Promise<{ url: string; html: string } | null> {
  const { renderListingHtml: render } = await import('./listing-browser.js');
  return render(rawUrl);
}

async function fetchListing(rawUrl: string): Promise<PublicListing> {
  let current = await assertPublicHttpUrl(rawUrl);
  for (let hop = 0; hop < 4; hop += 1) {
    const response = await fetch(current, {
      redirect: 'manual',
      headers: {
        Accept: 'text/html,application/xhtml+xml',
        'User-Agent': 'Mozilla/5.0 (compatible; Kommex/1.0)',
      },
      signal: AbortSignal.timeout(12_000),
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) throw new DomainError('O link redirecionou sem informar o destino.');
      const next = await assertPublicHttpUrl(new URL(location, current).toString());
      if (ACCESS_WALL.test(`${next.pathname}${next.search}`)) {
        throw new DomainError('O Mercado Livre respondeu com a tela de acesso, não com o anúncio. O preço que aparece no navegador não veio nesta consulta.');
      }
      current = next;
      continue;
    }
    if (!response.ok) {
      throw new DomainError('A página do anúncio não abriu. Confira o link ou tente outro anúncio.');
    }
    const type = response.headers.get('content-type') ?? '';
    if (/^(image|audio|video|font)\//i.test(type)) {
      throw new DomainError('Esse link não é uma página de anúncio.');
    }
    const html = await readListingHtml(response);
    if (!looksLikeListingDocument(type, html)) {
      throw new DomainError('Esse link não é uma página de anúncio.');
    }
    const listing = parseListingHtml(html, current.toString());
    if (isListingChallenge(listing.title, html)) {
      throw new DomainError('Esse site pediu uma verificação em vez de mostrar o anúncio.');
    }
    if (!listing.searchName && !listing.price) {
      throw new DomainError('A página abriu, mas não mostrou o nome nem o preço do anúncio.');
    }
    return listing;
  }
  throw new DomainError('O link redirecionou demais.');
}

async function readListingHtml(response: Response): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return (await response.text()).slice(0, 2_000_000);
  const decoder = new TextDecoder();
  let html = '';
  while (html.length < 2_000_000) {
    const { done, value } = await reader.read();
    if (done) break;
    html += decoder.decode(value, { stream: true });
    if (html.includes('</title>') && confidentPrice(html)) {
      await reader.cancel().catch(() => undefined);
      break;
    }
  }
  return html;
}

export async function assertPublicHttpUrl(raw: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new DomainError('Informe um link http ou https.');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new DomainError('O link precisa começar com http ou https.');
  }
  if (url.username || url.password) throw new DomainError('O link não pode levar usuário ou senha.');
  const host = url.hostname.replace(/\.+$/g, '').toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host === '0.0.0.0' ||
    host === 'metadata.google.internal'
  ) {
    throw new DomainError('Esse link aponta para um endereço interno.');
  }
  const literal = host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
  let addresses: string[];
  if (isIP(literal)) addresses = [literal];
  else {
    try {
      addresses = (await lookup(literal, { all: true, verbatim: true })).map((item) => item.address);
    } catch {
      throw new DomainError('Não foi possível encontrar esse site.');
    }
  }
  if (!addresses.length || addresses.some((address) => isPrivateAddress(address))) {
    throw new DomainError('Esse link aponta para um endereço interno.');
  }
  return url;
}

export function normalizePrice(value: unknown): string | null {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0) return null;
    return money(new Decimal(value.toString())).toFixed(2);
  }
  if (typeof value !== 'string') return null;
  const numeric = value.trim().replace(/[^\d,.-]/g, '');
  if (!/\d/.test(numeric)) return null;
  const lastComma = numeric.lastIndexOf(',');
  const lastDot = numeric.lastIndexOf('.');
  let normalized = numeric;
  if (lastComma >= 0 && lastDot >= 0) {
    normalized = lastComma > lastDot ? numeric.replace(/\./g, '').replace(',', '.') : numeric.replace(/,/g, '');
  } else if (lastComma >= 0) {
    const decimals = numeric.length - lastComma - 1;
    normalized = decimals === 1 || decimals === 2 ? numeric.replace(',', '.') : numeric.replace(/,/g, '');
  } else if (/^\d{1,3}(\.\d{3})+$/.test(numeric)) {
    normalized = numeric.replace(/\./g, '');
  }
  try {
    const decimal = money(new Decimal(normalized));
    if (decimal.isNegative()) return null;
    return decimal.toFixed(2);
  } catch {
    return null;
  }
}

function isPrivateAddress(address: string): boolean {
  const normalized = address.toLowerCase();
  const mapped = normalized.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped?.[1]) return isPrivateAddress(mapped[1]);
  if (normalized === '::1' || normalized === '::') return true;
  if (normalized.startsWith('fc') || normalized.startsWith('fd') || normalized.startsWith('fe80:')) return true;
  if (normalized.includes(':')) return false;
  const parts = normalized.split('.').map((part) => Number(part));
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return true;
  const first = parts[0];
  const second = parts[1];
  if (first == null || second == null) return true;
  if (first === 10 || first === 127 || first === 0 || first === 255) return true;
  if (first === 169 && second === 254) return true;
  if (first === 192 && second === 168) return true;
  if (first === 172 && second >= 16 && second <= 31) return true;
  if (first === 100 && second >= 64 && second <= 127) return true;
  return false;
}

function publishedPrice(html: string, structuredPrice: string | null): string | null {
  return (
    confidentPrice(html, structuredPrice) ||
    nextDataPrice(html) ||
    dataPrice(html) ||
    labeledPrice(html) ||
    visibleCurrency(plainText(html))
  );
}

function confidentPrice(html: string, structuredPrice: string | null = null): string | null {
  return (
    mercadoLivreShelfPrice(html) ||
    amazonShelfPrice(html) ||
    splitShelfPrice(html) ||
    structuredPrice ||
    jsonLdProduct(html).price ||
    itemPropPrice(html) ||
    visiblePrice(html) ||
    normalizePrice(metaContent(html, 'product:price:amount')) ||
    normalizePrice(metaContent(html, 'og:price:amount'))
  );
}

function mercadoLivreShelfPrice(html: string): string | null {
  const current = html.match(
    /ui-pdp-price__second-line[\s\S]{0,1600}?itemprop=["']price["'][^>]*content=["']([\d.]+)["']/i,
  );
  if (current?.[1]) return normalizePrice(current[1]);
  if (!html.includes('andes-money-amount__fraction')) return null;
  return visiblePrice(html);
}

function amazonShelfPrice(html: string): string | null {
  const paying = html.match(
    /apex-pricetopay-value[\s\S]{0,700}?class=["'][^"']*a-offscreen[^"']*["'][^>]*>\s*([^<]+)/i,
  );
  if (paying?.[1]) return normalizePrice(paying[1]);
  const start = html.search(/id=["']corePrice_feature_div["']/i);
  const block = start < 0 ? '' : html.slice(start, start + 8000);
  const offscreen = block.match(/class=["'][^"']*a-offscreen[^"']*["'][^>]*>\s*([^<]+)/i)?.[1];
  if (offscreen) return normalizePrice(offscreen);
  const whole = (block || html).match(/a-price-whole">([\d.]+)<[\s\S]{0,160}?a-price-fraction">(\d{2})/i);
  if (whole?.[1] && whole[2] && (block || html.slice(0, html.indexOf(whole[0]))).includes('apex-pricetopay')) {
    return normalizePrice(`${whole[1].replace(/\./g, '')},${whole[2]}`);
  }
  const amount = html.match(/"priceAmount"\s*:\s*([\d.]+)/)?.[1];
  return amount ? normalizePrice(amount) : null;
}

function itemPropPrice(html: string): string | null {
  const tag = html.match(/<meta\b[^>]*itemprop=["']price["'][^>]*>/i)?.[0];
  if (!tag) return null;
  return normalizePrice(attributes(tag).content);
}

function nextDataPrice(html: string): string | null {
  const raw = html.match(/<script\b[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i)?.[1];
  if (!raw) return null;
  try {
    const found: string[] = [];
    collectSalePrices(JSON.parse(raw) as unknown, found, 0);
    const unique = [...new Set(found)];
    return unique.length === 1 ? unique[0]! : null;
  } catch {
    return null;
  }
}

function collectSalePrices(node: unknown, found: string[], depth: number): void {
  if (depth > 7 || found.length > 3) return;
  if (Array.isArray(node)) {
    if (node.length > 6) return;
    for (const item of node) collectSalePrices(item, found, depth + 1);
    return;
  }
  if (!node || typeof node !== 'object') return;
  const record = node as Record<string, unknown>;
  const sale =
    normalizePrice(record.salePrice) ??
    normalizePrice(record.bestPrice) ??
    normalizePrice(record.currentPrice) ??
    normalizePrice(record.sellingPrice) ??
    normalizePrice(record.price);
  const named = typeof record.name === 'string' || typeof record.title === 'string' || record.offers != null;
  if (sale && named && sale !== '0.00') found.push(sale);
  for (const value of Object.values(record)) {
    if (value && typeof value === 'object') collectSalePrices(value, found, depth + 1);
  }
}

function splitShelfPrice(html: string): string | null {
  const block = html.match(/data-testid=["'](?:price-value|product-price)["'][\s\S]{0,900}/i)?.[0];
  if (!block) return null;
  const integer = block.match(/data-testid=["'][^"']*integer[^"']*["'][^>]*>([\d.]+)/i)?.[1];
  if (!integer) return null;
  const cents = block.match(/data-testid=["'][^"']*cents[^"']*["'][^>]*>\s*,?\s*(\d{2})/i)?.[1];
  return normalizePrice(cents ? `${integer.replace(/\./g, '')},${cents}` : integer.replace(/\./g, ''));
}

function dataPrice(html: string): string | null {
  const match = html.match(/\b(?:data-price|data-product-price|data-sale-price)=["']([\d.,]+)["']/i);
  return match?.[1] ? normalizePrice(match[1]) : null;
}

function labeledPrice(html: string): string | null {
  const match = html.match(
    /(?:itemprop=["']price["']|class=["'][^"']*(?:price|preco|valor)[^"']*["']|data-testid=["'][^"']*price[^"']*["'])[^>]*>([\s\S]{0,400})/i,
  );
  if (!match?.[1]) return null;
  const text = plainText(match[1]);
  return visibleCurrency(text) ?? normalizePrice(text.match(/(\d{1,3}(?:\.\d{3})*,\d{2}|\d+[.,]\d{2})/)?.[1] ?? '');
}

function plainText(html: string): string {
  return decodeText(
    html
      .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
      .replace(/<(s|del)\b[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<[^>]+>/g, ' '),
  );
}

function visibleCurrency(text: string): string | null {
  const joined = text
    .replace(/(\d)\s*,\s*(\d{2})\b/g, '$1,$2')
    .replace(/R\$\s*(\d[\d.]*)\s+(\d{2})\b/g, (_, whole: string, cents: string) => `R$${whole},${cents}`);
  const current = joined.match(/\bpor\s+R\$\s*(\d{1,3}(?:\.\d{3})*,\d{2})/i);
  if (current?.[1]) return normalizePrice(current[1]);
  for (const match of joined.matchAll(/R\$\s*(\d{1,3}(?:\.\d{3})*,\d{2})/gi)) {
    const index = match.index ?? 0;
    const before = joined.slice(Math.max(0, index - 28), index).toLowerCase();
    if (/\d\s*x\s*de\s*$/.test(before) || /vez(?:es)?\s+de\s*$/.test(before) || /frete\s*$/.test(before)) continue;
    return normalizePrice(match[1] ?? '');
  }
  return null;
}

function visiblePrice(html: string): string | null {
  const withoutStruck = html.replace(/<s\b[\s\S]*?<\/s>/gi, '');
  const withCents = withoutStruck.match(
    /andes-money-amount__fraction[^>]*>([\d.]+)<[\s\S]{0,240}?andes-money-amount__cents[^>]*>(\d{2})</,
  );
  if (withCents?.[1] && withCents[2]) return normalizePrice(`${withCents[1].replace(/\./g, '')},${withCents[2]}`);
  const whole = withoutStruck.match(/andes-money-amount__fraction[^>]*>([\d.]+)</);
  return whole?.[1] ? normalizePrice(whole[1].replace(/\./g, '')) : null;
}

function headingText(html: string): string | null {
  const match = html.match(/<(?:h1|h2)\b[^>]*class="[^"]*ui-pdp-title[^"]*"[^>]*>([\s\S]*?)<\/(?:h1|h2)>/i);
  return match?.[1] ? decodeText(match[1].replace(/<[^>]+>/g, ' ')) : null;
}

function jsonLdProduct(html: string): { name: string | null; price: string | null } {
  const scripts = html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi);
  for (const script of scripts) {
    const body = script[1]?.trim();
    if (!body) continue;
    try {
      const found = findProduct(JSON.parse(body) as unknown);
      if (found.name || found.price) return found;
    } catch {
      continue;
    }
  }
  return { name: null, price: null };
}

function findProduct(node: unknown): { name: string | null; price: string | null } {
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findProduct(item);
      if (found.name || found.price) return found;
    }
    return { name: null, price: null };
  }
  if (!node || typeof node !== 'object') return { name: null, price: null };
  const record = node as Record<string, unknown>;
  const types = Array.isArray(record['@type']) ? record['@type'] : [record['@type']];
  if (types.some((type) => type === 'Product' || type === 'IndividualProduct')) {
    return {
      name: typeof record.name === 'string' ? record.name : null,
      price: offerPrice(record.offers),
    };
  }
  if (record['@graph']) return findProduct(record['@graph']);
  return { name: null, price: null };
}

function offerPrice(offer: unknown): string | null {
  if (Array.isArray(offer)) {
    for (const item of offer) {
      const price = offerPrice(item);
      if (price) return price;
    }
    return null;
  }
  if (!offer || typeof offer !== 'object') return normalizePrice(offer);
  const row = offer as Record<string, unknown>;
  return (
    normalizePrice(row.price) ??
    normalizePrice(row.lowPrice) ??
    (row.priceSpecification ? offerPrice(row.priceSpecification) : null)
  );
}

function metaContent(html: string, key: string): string | null {
  const tags = html.match(/<meta\b[^>]*>/gi) ?? [];
  for (const tag of tags) {
    const attrs = attributes(tag);
    const property = (attrs.property ?? attrs.name ?? '').toLowerCase();
    if (property === key.toLowerCase() && attrs.content) return decodeText(attrs.content);
  }
  return null;
}

function attributes(tag: string): Record<string, string> {
  const found: Record<string, string> = {};
  for (const match of tag.matchAll(/([:\w-]+)\s*=\s*("([^"]*)"|'([^']*)')/g)) {
    const name = match[1]?.toLowerCase();
    const value = match[3] ?? match[4] ?? '';
    if (name) found[name] = value;
  }
  return found;
}

function tagText(html: string, tag: string): string | null {
  const match = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, 'i').exec(html);
  return match?.[1] ? decodeText(match[1].replace(/<[^>]+>/g, ' ')) : null;
}

function decodeText(value: string): string {
  return value
    .replace(/&#(\d+);/g, (_, digits: string) => String.fromCodePoint(Number(digits)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}
