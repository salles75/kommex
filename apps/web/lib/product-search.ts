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

function tokenHit(productToken: string, queryToken: string): 'exact' | 'prefix' | null {
  if (productToken === queryToken) return 'exact';
  if (queryToken.length < 2) return null;
  if (/^\d+$/.test(queryToken)) {
    return queryToken.length >= 4 && productToken.startsWith(queryToken) ? 'prefix' : null;
  }
  return productToken.startsWith(queryToken) ? 'prefix' : null;
}

function scoreText(parts: Array<string | null | undefined>, query: string): number | null {
  const queryTokens = tokenize(query);
  if (!queryTokens.length) return 0;
  const present = parts.filter((part): part is string => Boolean(part?.trim()));
  const tokens = tokenize(present.join(' '));
  let score = 0;
  for (const queryToken of queryTokens) {
    let best: 'exact' | 'prefix' | null = null;
    for (const token of tokens) {
      const hit = tokenHit(token, queryToken);
      if (hit === 'exact') {
        best = 'exact';
        break;
      }
      if (hit === 'prefix') best = 'prefix';
    }
    if (!best) return null;
    score += best === 'exact' ? 20 : 8;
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
