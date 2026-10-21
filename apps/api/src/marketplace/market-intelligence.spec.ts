import { analyzeMarket, categoryOpportunity, profitSide, type CategoryNode, type ObservedListing } from './market-intelligence';

const category: CategoryNode = {
  id: 'MLB447782',
  name: 'Cadeiras Gamer',
  listingCount: 7061,
  path: ['Informática', 'Acessórios para PC Gaming', 'Cadeiras Gamer'],
  children: [],
};

const listings: ObservedListing[] = [
  {
    id: 'MLB1',
    title: 'Cadeira Alfa',
    permalink: 'https://www.mercadolivre.com.br/alfa',
    thumbnail: null,
    price: '500.00',
    soldQuantity: 80,
    sellerName: 'Loja A',
    freeShipping: true,
    condition: 'NEW',
  },
  {
    id: 'MLB2',
    title: 'Cadeira Beta',
    permalink: 'https://www.mercadolivre.com.br/beta',
    thumbnail: null,
    price: '700.00',
    soldQuantity: 10,
    sellerName: 'Loja B',
    freeShipping: false,
    condition: 'NEW',
  },
  {
    id: 'MLB3',
    title: 'Cadeira Alfa 2',
    permalink: 'https://www.mercadolivre.com.br/alfa-2',
    thumbnail: null,
    price: '450.00',
    soldQuantity: 40,
    sellerName: 'Loja A',
    freeShipping: true,
    condition: 'USED',
  },
];

describe('market intelligence', () => {
  it('estimates classic and premium profit from the published fee and the informed cost', () => {
    const classic = profitSide('100', '40', 'gold_special');
    expect(classic).toMatchObject({
      feePercent: '14.00',
      feeAmount: '14.00',
      receives: '86.00',
      profit: '46.00',
      marginPercent: '46.00',
      belowCost: false,
    });
    const premium = profitSide('100', '90', 'gold_pro');
    expect(premium.profit).toBe('-9.00');
    expect(premium.belowCost).toBe(true);
  });

  it('ranks published sales, groups sellers and does not invent hidden sales', () => {
    const report = analyzeMarket({
      query: 'cadeira gamer',
      connected: true,
      limitation: null,
      discovery: { domainName: 'Cadeiras de escritório', category },
      suggestions: ['cadeira gamer reclinável'],
      listings,
      totalResults: 7061,
      price: '500',
      cost: '200',
    });

    expect(report.bestSellers.map((item) => item.id)).toEqual(['MLB1', 'MLB3', 'MLB2']);
    expect(report.summary).toMatchObject({
      sampleSize: 3,
      sellers: 2,
      soldObserved: 130,
      soldPublished: true,
      priceMin: '450.00',
      priceAverage: '500.00',
      priceAverageBasis: 'published_sales',
      priceMax: '700.00',
    });
    expect(report.competitors[0]).toMatchObject({
      sellerName: 'Loja A',
      listings: 2,
      soldObserved: 120,
      priceMin: '450.00',
      priceMax: '500.00',
    });
    expect(report.profitability.classic?.profit).toBe('230.00');
    expect(report.profitability.position).toContain('mais barato');
    expect(report.opportunities.some((item) => item.listingId === 'MLB1')).toBe(true);
  });

  it('keeps the best-seller list empty when the ads do not publish a sold quantity', () => {
    const report = analyzeMarket({
      query: 'cadeira',
      connected: false,
      limitation: 'sem conta',
      discovery: null,
      suggestions: [],
      listings: listings.map((listing) => ({ ...listing, soldQuantity: null })),
      totalResults: null,
      price: null,
      cost: null,
    });
    expect(report.bestSellers).toEqual([]);
    expect(report.summary.soldObserved).toBeNull();
    expect(report.summary.soldPublished).toBe(false);
    expect(report.summary.priceAverage).toBe('550.00');
    expect(report.summary.priceAverageBasis).toBe('asking');
    expect(report.profitability.classic?.price).toBe('500.00');
  });

  it('compares the pasted ad price with the seller price', () => {
    const below = analyzeMarket({
      query: 'lampada',
      connected: false,
      limitation: null,
      discovery: null,
      suggestions: [],
      listings: [],
      totalResults: null,
      price: '15',
      cost: null,
      reference: {
        url: 'https://www.mercadolivre.com.br/up/MLBU1',
        site: 'mercadolivre.com.br',
        title: 'Lampada',
        price: '32.56',
        note: null,
        yourPrice: null,
        difference: null,
        compared: null,
      },
    });
    expect(below.reference).toMatchObject({ yourPrice: '15.00', difference: '17.56', compared: 'below' });

    const above = analyzeMarket({
      query: 'lampada',
      connected: false,
      limitation: null,
      discovery: null,
      suggestions: [],
      listings: [],
      totalResults: null,
      price: '40',
      cost: null,
      reference: below.reference,
    });
    expect(above.reference).toMatchObject({ yourPrice: '40.00', difference: '7.44', compared: 'above' });
  });

  it('explains a crowded category from the public listing count', () => {
    const reading = categoryOpportunity(category, [
      { id: category.id, name: category.name, listingCount: 7061, sharePercent: '10.0' },
      { id: 'MLB2', name: 'Outra', listingCount: 63549, sharePercent: '90.0' },
    ]);
    expect(reading.score).toBeGreaterThan(40);
    expect(reading.reason).toContain('7.061');
    expect(reading.reason).toContain('categorias vizinhas');
  });
});
