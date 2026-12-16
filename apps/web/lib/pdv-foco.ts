const UNIDADES_COM_QUANTIDADE = new Set(['KG', 'G', 'L', 'ML']);

export function unidadePedeQuantidade(unit: string): boolean {
  return UNIDADES_COM_QUANTIDADE.has(unit);
}

export function focoAposLeitura(
  product: { unit: string; price: number | null },
  quantidadeExplicita: boolean,
): 'busca' | 'quantidade' | 'preco' {
  if (product.price == null || product.price <= 0) return 'preco';
  if (!quantidadeExplicita && unidadePedeQuantidade(product.unit)) return 'quantidade';
  return 'busca';
}
