import { marketplaceDescription, marketplacePrice, marketplaceTitle, marketplaceUnits, packageCentimeters, shopeeCategoryId, shopeeSign, shopeeWeightKg } from './marketplace-rules';

describe('marketplace rules', () => {
  it('keeps a title inside the channel limit', () => {
    expect(marketplaceTitle('Caderno universitário 96 folhas')).toBe('Caderno universitário 96 folhas');
    expect(marketplaceTitle('A'.repeat(80), 120)).toHaveLength(80);
  });

  it('refuses a title outside the channel limit', () => {
    expect(() => marketplaceTitle('Caderno curto')).toThrow(/entre 20 e 60/);
    expect(() => marketplaceTitle('A'.repeat(80))).toThrow(/entre 20 e 60/);
  });

  it('refuses a description that the marketplaces would reject', () => {
    expect(() => marketplaceDescription('Curta')).toThrow(/20 caracteres/);
    expect(marketplaceDescription('Descrição completa do produto para anúncio.')).toContain('Descrição');
  });

  it('floors the available quantity and keeps the price in cents', () => {
    expect(marketplaceUnits('10.9000')).toBe(10);
    expect(marketplaceUnits('0.9999')).toBe(0);
    expect(marketplaceUnits('-2')).toBe(0);
    expect(marketplacePrice('10.125')).toBe('10.13');
    expect(() => marketplacePrice('0')).toThrow(/preço maior que zero/);
  });

  it('reads the Shopee weight and category without inventing either', () => {
    expect(shopeeWeightKg('0.25')).toBe('0.250');
    expect(() => shopeeWeightKg(null)).toThrow(/peso bruto/);
    expect(packageCentimeters('10.4')).toBe(10);
    expect(packageCentimeters('10.5')).toBe(11);
    expect(shopeeCategoryId('100629')).toBe(100629);
    expect(() => shopeeCategoryId('MLB1055')).toThrow(/número da categoria/);
  });

  it('signs Shopee requests with HMAC-SHA256', () => {
    expect(shopeeSign('parceiro', '1000/api/v2/shop/auth_partner1700000000')).toBe(
      'bc01eb4388cd438bb93e96fe00df56159f2132ce1269c99e5c2e1f08d34cf3be',
    );
  });
});
