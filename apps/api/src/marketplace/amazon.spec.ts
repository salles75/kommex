import { amazonListingAttributes, type AmazonListingInput } from './amazon';

const listing: AmazonListingInput = {
  sku: 'OSRAM-H4',
  productType: 'AUTO_ACCESSORY',
  title: 'Lampada Osram Night Breaker H4',
  description: 'Lampada automotiva para farol, vendida unitaria.',
  brand: 'Osram',
  gtin: '4052899232738',
  price: '47.40',
  condition: 'NEW',
  imageUrl: 'https://example.com/osram.jpg',
  units: 3,
  bullets: ['Mais luz na estrada'],
  manufacturer: 'Osram',
  searchTerms: 'lampada h4',
  color: null,
  size: null,
  weightKg: '0.12',
  packageLengthCm: null,
  packageWidthCm: null,
  packageHeightCm: null,
};

describe('Amazon listing', () => {
  it('sends the required offer fields and the recommended bullet in Brazilian Portuguese', () => {
    const attributes = amazonListingAttributes(listing);
    expect(attributes.item_name?.[0]).toMatchObject({ value: listing.title, language_tag: 'pt_BR' });
    expect(attributes.brand?.[0]).toMatchObject({ value: 'Osram' });
    expect(attributes.condition_type?.[0]).toMatchObject({ value: 'new_new' });
    expect(attributes.externally_assigned_product_identifier?.[0]).toMatchObject({ type: 'ean', value: listing.gtin });
    expect(attributes.purchasable_offer?.[0]).toMatchObject({ currency: 'BRL' });
    expect(attributes.fulfillment_availability?.[0]).toMatchObject({ quantity: 3 });
    expect(attributes.bullet_point?.[0]).toMatchObject({ value: 'Mais luz na estrada' });
    expect(attributes.manufacturer?.[0]).toMatchObject({ value: 'Osram' });
    expect(attributes.color).toBeUndefined();
  });
});
