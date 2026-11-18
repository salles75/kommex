import { sameCompany } from './company-name';

describe('same company', () => {
  it('treats the typed name and the installed name as the same company', () => {
    expect(sameCompany('Mercado Bom Preço', 'mercado-bom-preco')).toBe(true);
    expect(sameCompany('Mercado Bom Preço', 'Mercado Bom Preço')).toBe(true);
    expect(sameCompany('Mercado Bom Preço', 'Outra Loja')).toBe(false);
  });
});
