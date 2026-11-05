export function splitScan<T extends { sku?: string | null; barcode?: string | null; code?: string | null }>(
  value: string,
  products: readonly T[],
): { quantity: string; code: string } | null {
  const text = value.trim();
  const prefixed = text.match(/^(\d{1,3}(?:[.,]\d+)?)\*(.*)$/);
  if (prefixed?.[1]) {
    return { quantity: prefixed[1].replace('.', ','), code: (prefixed[2] ?? '').trim() };
  }
  const leading = text.match(/^\*(\d+(?:[.,]\d+)?)(.*)$/);
  if (!leading?.[1]) return null;
  const amount = leading[1];
  const tail = (leading[2] ?? '').trim().replace(/^\*/, '');
  if (tail && !/^\d+$/.test(amount)) {
    return { quantity: amount.replace('.', ','), code: tail };
  }
  if (tail) return { quantity: amount.replace('.', ','), code: tail };
  const digits = amount.replace(/\D/g, '');
  for (let size = 1; size <= Math.min(3, digits.length - 8); size += 1) {
    const code = digits.slice(size);
    if (findProductByCode(products, code)) return { quantity: digits.slice(0, size), code };
  }
  return { quantity: amount.replace('.', ','), code: '' };
}

export function findProductByCode<
  T extends { sku?: string | null; barcode?: string | null; code?: string | null },
>(products: readonly T[], code: string): T | undefined {
  const value = code.trim();
  if (!value) return undefined;
  return products.find(
    (product) => product.barcode === value || product.sku === value || product.code === value,
  );
}
