export interface ProductSearchFields {
  name: string;
  sku?: string | null;
  code?: string | null;
  barcode?: string | null;
  brand?: string | null;
  category?: string | null;
}

const UNIT_WORDS: Record<string, string> = {
  litro: 'l',
  litros: 'l',
  lt: 'l',
  mililitro: 'ml',
  mililitros: 'ml',
  quilo: 'kg',
  quilos: 'kg',
  kilo: 'kg',
  kilos: 'kg',
  grama: 'g',
  gramas: 'g',
  unidade: 'un',
  unidades: 'un',
  caixa: 'cx',
  caixas: 'cx',
  pacote: 'pc',
  pacotes: 'pc',
};

function fold(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR');
}

function tokenize(value: string): string[] {
  const separated = fold(value).replace(/(\d+)\s*(ml|kg|g|l|un|cx|pc)\b/g, '$1 $2');
  return separated
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map((token) => UNIT_WORDS[token] ?? token);
}

function tokenHit(productToken: string, queryToken: string): 'exact' | 'prefix' | 'near' | null {
  if (productToken === queryToken) return 'exact';
  if (queryToken.length < 2) return null;
  if (/^\d+$/.test(queryToken)) {
    return queryToken.length >= 4 && productToken.startsWith(queryToken) ? 'prefix' : null;
  }
  if (productToken.startsWith(queryToken)) return 'prefix';
  if (queryToken.length < 5 || productToken.length < 5) return null;
  const limit = queryToken.length >= 8 ? 2 : 1;
  if (editDistance(queryToken, productToken) <= limit) return 'near';
  const queryKey = phoneticKey(queryToken);
  const productKey = phoneticKey(productToken);
  if (queryKey.length >= 3 && queryKey === productKey) return 'near';
  return null;
}

function phoneticKey(token: string): string {
  return token
    .replace(/ch/g, 'x')
    .replace(/lh/g, 'l')
    .replace(/nh/g, 'n')
    .replace(/ph/g, 'f')
    .replace(/qu/g, 'k')
    .replace(/ss/g, 's')
    .replace(/rr/g, 'r')
    .replace(/sc/g, 's')
    .replace(/[ckq]/g, 'k')
    .replace(/[sz]/g, 's')
    .replace(/h/g, '')
    .replace(/y/g, 'i')
    .replace(/w/g, 'v')
    .replace(/[aeiou]/g, '');
}

function editDistance(left: string, right: string): number {
  if (Math.abs(left.length - right.length) > 2) return 3;
  const previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let row = 1; row <= left.length; row += 1) {
    let diagonal = previous[0] ?? 0;
    previous[0] = row;
    let best = row;
    for (let column = 1; column <= right.length; column += 1) {
      const saved = previous[column] ?? 0;
      const cost = left[row - 1] === right[column - 1] ? 0 : 1;
      const next = Math.min((previous[column - 1] ?? 0) + 1, saved + 1, diagonal + cost);
      diagonal = saved;
      previous[column] = next;
      if (next < best) best = next;
    }
    if (best > 2) return 3;
  }
  return previous[right.length] ?? 3;
}

function scoreText(parts: Array<string | null | undefined>, query: string): number | null {
  const queryTokens = tokenize(query);
  if (!queryTokens.length) return 0;
  const present = parts.filter((part): part is string => Boolean(part?.trim()));
  const tokens = tokenize(present.join(' '));
  let score = 0;
  for (const queryToken of queryTokens) {
    let best: 'exact' | 'prefix' | 'near' | null = null;
    for (const token of tokens) {
      const hit = tokenHit(token, queryToken);
      if (hit === 'exact') {
        best = 'exact';
        break;
      }
      if (hit === 'prefix') best = 'prefix';
      else if (hit === 'near' && best === null) best = 'near';
    }
    if (!best) return null;
    score += best === 'exact' ? 20 : best === 'prefix' ? 8 : 4;
  }
  const compactQuery = fold(query).replace(/[^a-z0-9]/g, '');
  if (
    compactQuery.length > 0 &&
    present.some((part) => fold(part).replace(/[^a-z0-9]/g, '') === compactQuery)
  ) {
    score += 1000;
  }
  if (tokens[0] && tokenHit(tokens[0], queryTokens[0]!) !== null) score += 15;
  score -= Math.max(0, tokens.length - queryTokens.length);
  return score;
}

export function searchByKeywords<T>(
  items: readonly T[],
  query: string,
  textOf: (item: T) => Array<string | null | undefined>,
  limit?: number,
): T[] {
  const tokens = tokenize(query);
  if (!tokens.length) return [...items];
  const ranked = items
    .map((item) => ({ item, score: scoreText(textOf(item), query) }))
    .filter((row): row is { item: T; score: number } => row.score !== null)
    .sort((left, right) => right.score - left.score);
  const matches = ranked.map((row) => row.item);
  return limit === undefined ? matches : matches.slice(0, limit);
}

export function searchProducts<T extends ProductSearchFields>(
  products: readonly T[],
  query: string,
  limit?: number,
): T[] {
  return searchByKeywords(
    products,
    query,
    (product) => [product.name, product.sku, product.code, product.barcode, product.brand, product.category],
    limit,
  );
}
