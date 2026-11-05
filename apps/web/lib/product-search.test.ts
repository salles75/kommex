import { describe, expect, it } from 'vitest';

import { searchProducts } from './product-search';

const catalog = [
  { id: '1', name: 'Coca-Cola 2L', sku: 'COCA-2L', barcode: '7891000000001', brand: 'Coca-Cola' },
  { id: '2', name: 'Coca-Cola 2L Zero', sku: 'COCA-2L-Z', barcode: '7891000000002', brand: 'Coca-Cola' },
  { id: '3', name: 'Coca-Cola Lata 350ml', sku: 'COCA-350', barcode: '7891000000003', brand: 'Coca-Cola' },
  { id: '4', name: 'Açúcar Cristal 1kg', sku: 'ACU-1', barcode: null, brand: null },
  { id: '5', name: 'Arroz Tipo 1 5 kg', sku: 'ARR-5', barcode: null, brand: 'Tio João' },
  { id: '6', name: 'Feijão Carioca 5 kg', sku: 'FEI-5', barcode: null, brand: null },
  { id: '7', name: 'Limão Tahiti', sku: 'LIM-1', barcode: null, brand: null },
];

describe('searchProducts', () => {
  it('finds the closest product from unordered keywords and size', () => {
    const matches = searchProducts(catalog, 'coca 2l');
    expect(matches.map((product) => product.id)).toEqual(['1', '2']);
  });

  it('accepts words in any order and unit names', () => {
    expect(searchProducts(catalog, '2 litros coca').map((product) => product.id)).toEqual(['1', '2']);
  });

  it('ignores accents', () => {
    expect(searchProducts(catalog, 'acucar').map((product) => product.id)).toEqual(['4']);
  });

  it('does not treat a short number as the start of a bigger size', () => {
    expect(searchProducts(catalog, 'coca 2').map((product) => product.id)).toEqual(['1', '2']);
  });

  it('keeps a single-letter unit from matching another word', () => {
    expect(searchProducts(catalog, '2 litros').map((product) => product.id)).not.toContain('7');
  });

  it('combines brand and name', () => {
    expect(searchProducts(catalog, 'tio arroz 5kg').map((product) => product.id)).toEqual(['5']);
  });

  it('matches the start of each word', () => {
    expect(searchProducts(catalog, 'arr tio').map((product) => product.id)).toEqual(['5']);
  });

  it('puts an exact code ahead of a name that only contains it', () => {
    const matches = searchProducts(
      [
        { id: 'kit', name: 'Kit COCA-2L promocional', sku: 'KIT-1', barcode: null },
        catalog[0]!,
      ],
      'COCA-2L',
    );
    expect(matches[0]?.id).toBe('1');
  });

  it('finds a barcode by its first digits', () => {
    expect(searchProducts(catalog, '7891000000001').map((product) => product.id)).toEqual(['1']);
    expect(searchProducts(catalog, '789100000000').map((product) => product.id)).toHaveLength(3);
  });

  it('returns the catalog when the query is empty', () => {
    expect(searchProducts(catalog, '   ')).toHaveLength(catalog.length);
  });

  it('finds a product by a close or phonetic name', () => {
    const gum = [{ id: 'gum', name: 'Xiclete Hortelã', sku: 'XIC-1', barcode: null, brand: null }];
    expect(searchProducts(gum, 'chiclete').map((product) => product.id)).toEqual(['gum']);
    expect(searchProducts(gum, 'xicleti').map((product) => product.id)).toEqual(['gum']);
  });
});
