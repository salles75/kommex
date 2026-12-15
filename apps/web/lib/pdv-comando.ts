export type ComandoBalcao =
  | { tipo: 'quantidade'; quantidade: string }
  | { tipo: 'busca'; texto: string; quantidade: string };

function quantidade(value: string): string | null {
  const normal = value.trim().replace(',', '.');
  const number = Number(normal);
  if (!Number.isFinite(number) || number <= 0) return null;
  return String(number);
}

export function comandoDeBalcao(raw: string, proxima = '1'): ComandoBalcao {
  const texto = raw.trim();
  const soQuantidade = texto.match(/^\*(\d+(?:[.,]\d+)?)$/);
  if (soQuantidade) {
    return { tipo: 'quantidade', quantidade: quantidade(soQuantidade[1] ?? '') ?? '1' };
  }
  const prefixo = texto.match(/^(\d+(?:[.,]\d+)?)\*(.+)$/);
  if (prefixo?.[2]?.trim()) {
    return {
      tipo: 'busca',
      texto: prefixo[2].trim(),
      quantidade: quantidade(prefixo[1] ?? '') ?? proxima,
    };
  }
  return { tipo: 'busca', texto, quantidade: proxima };
}
