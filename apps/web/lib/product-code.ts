export function findProductByCode<
  T extends { sku?: string | null; barcode?: string | null; code?: string | null },
>(products: readonly T[], code: string): T | undefined {
  const value = code.trim();
  if (!value) return undefined;
  return products.find(
    (product) => product.barcode === value || product.sku === value || product.code === value,
  );
}
