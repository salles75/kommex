import { assertPublicHttpUrl, listingSearchName, looksLikeListingDocument, mercadoLivreItemId, normalizePrice, parseListingHtml, productPageUrl } from './listing-page';

const page = `
<html>
  <head>
    <title>Cadeira Gamer Alpha | Mercado Livre</title>
    <meta property="og:title" content="Cadeira Gamer Alpha" />
    <script type="application/ld+json">
      {
        "@type": "Product",
        "name": "Cadeira Gamer Alpha",
        "offers": { "@type": "Offer", "price": "1.299,90", "priceCurrency": "BRL" }
      }
    </script>
  </head>
</html>`;

describe('public listing page', () => {
  it('reads the product name and the brazilian price from the page', () => {
    const listing = parseListingHtml(page, 'https://www.mercadolivre.com.br/cadeira-gamer-alpha');
    expect(listing.site).toBe('mercadolivre.com.br');
    expect(listing.searchName).toBe('Cadeira Gamer Alpha');
    expect(listing.price).toBe('1299.90');
  });

  it('drops the store name from the search text', () => {
    expect(listingSearchName('Fone Pulse - Amazon.com.br')).toBe('Fone Pulse');
    expect(listingSearchName('Fone Pulse | Mercado Livre')).toBe('Fone Pulse');
    expect(listingSearchName('Mercado Livre')).toBe('');
  });

  it('reads the price the buyer pays on Mercado Livre and on Amazon', () => {
    const mercadoLivre = `
      <h1 class="ui-pdp-title">Lampada Led M5 H6 6500k Para Yamaha Neo 115 2007</h1>
      <script>{"price":99.9}</script>
      <s class="andes-money-amount--previous"><span class="andes-money-amount__fraction">34</span><span class="andes-money-amount__cents">28</span></s>
      <div class="ui-pdp-price__second-line">
        <meta itemprop="price" content="32.56">
        <span class="andes-money-amount__fraction">32</span>
        <span class="andes-money-amount__cents">56</span>
      </div>
    `;
    expect(parseListingHtml(mercadoLivre, 'https://www.mercadolivre.com.br/up/MLBU1946061441').price).toBe('32.56');

    const amazon = `
      <title>Lâmpada LED H6/M5 OSRAM LED X-Racer : Amazon.com.br</title>
      <script type="application/ld+json">{"@type":"Product","offers":{"price":"60.85"}}</script>
      <span class="a-offscreen">R$60,85</span>
      <div id="corePrice_feature_div"></div>
      <span class="a-price apex-pricetopay-value"><span class="a-offscreen">R$47,40</span></span>
    `;
    const listing = parseListingHtml(amazon, 'https://www.amazon.com.br/dp/B08J4JDF3L');
    expect(listing.price).toBe('47.40');
    expect(listing.searchName).toBe('Lâmpada LED H6/M5 OSRAM LED X-Racer');
  });

  it('reads the current price shown on a Mercado Livre ad, not the crossed-out one', () => {
    const html = `
      <h1 class="ui-pdp-title">Lampada Led M5 H6 6500k Para Yamaha Neo 115 2007</h1>
      <s><span class="andes-money-amount__fraction">34</span><span class="andes-money-amount__cents">20</span></s>
      <span class="andes-money-amount__fraction">32</span>
      <span class="andes-money-amount__cents">56</span>
    `;
    const listing = parseListingHtml(html, 'https://www.mercadolivre.com.br/up/MLBU1946061441?pdp_filters=item_id:MLB5100877076');
    expect(listing.searchName).toBe('Lampada Led M5 H6 6500k Para Yamaha Neo 115 2007');
    expect(listing.price).toBe('32.56');
    expect(mercadoLivreItemId(listing.url)).toBe('MLB5100877076');
  });

  it('keeps a dotted json price and a grouped brazilian price apart', () => {
    expect(normalizePrice('899.90')).toBe('899.90');
    expect(normalizePrice('R$ 1.299,90')).toBe('1299.90');
    expect(normalizePrice(450)).toBe('450.00');
  });

  it('reads an Amazon ad from the address-bar link, without the tracking query', () => {
    const pasted =
      'https://www.amazon.com.br/L%C3%A2mpada-LED-H6-Osram-X-Racer/dp/B08J4JDF3L/ref=asc_df_B08J4JDF3L?tag=googleshopp00-20&language=pt_BR';
    expect(productPageUrl(pasted)).toBe('https://www.amazon.com.br/dp/B08J4JDF3L');
    expect(productPageUrl('https://www.amazon.com.br/gp/product/b08j4jdf3l/ref=x')).toBe(
      'https://www.amazon.com.br/dp/B08J4JDF3L',
    );
    expect(productPageUrl('https://www.mercadolivre.com.br/up/MLBU1')).toBe('https://www.mercadolivre.com.br/up/MLBU1');
  });

  it('reads the sale price from a store that is not Mercado Livre', () => {
    const magazine = `
      <title>Lâmpada Osram H4 | Magazine Luiza</title>
      <p>7x de R$ 15,81 sem juros</p>
      <div class="price-template__price">R$ 110,67</div>
    `;
    expect(parseListingHtml(magazine, 'https://www.magazineluiza.com.br/lampada/p/abc123').price).toBe('110.67');

    const split = `
      <h1>Lâmpada Osram</h1>
      <div data-testid="price-value">
        <span data-testid="price-value-integer">110</span>
        <span data-testid="price-value-split-cents-decimal">67</span>
      </div>
      <span data-testid="price-original">150,00</span>
    `;
    expect(parseListingHtml(split, 'https://www.magazineluiza.com.br/lampada/p/abc123').price).toBe('110.67');

    const discount = `
      <h1>Fone Pulse</h1>
      <span class="price">de R$ 150,00 por R$ 89,90</span>
    `;
    expect(parseListingHtml(discount, 'https://www.lojaexemplo.com.br/fone-pulse').price).toBe('89.90');
    expect(parseListingHtml(discount, 'https://www.lojaexemplo.com.br/fone-pulse').site).toBe('lojaexemplo.com.br');

    const nextData = `
      <title>SSD Kingston</title>
      <script id="__NEXT_DATA__" type="application/json">
        {"props":{"pageProps":{"product":{"name":"SSD Kingston","price":"199.90","listPrice":"249.90"}}}}
      </script>
    `;
    expect(parseListingHtml(nextData, 'https://www.americanas.com.br/ssd/p').price).toBe('199.90');
  });

  it('accepts an ad page when the site omits the html content type', () => {
    expect(looksLikeListingDocument('', '<!doctype html><html></html>')).toBe(true);
    expect(looksLikeListingDocument('text/html;charset=UTF-8', 'plain')).toBe(true);
    expect(looksLikeListingDocument('image/jpeg', 'not a page')).toBe(false);
  });

  it('refuses a link that points at the machine itself', async () => {
    await expect(assertPublicHttpUrl('http://127.0.0.1/anuncio')).rejects.toThrow('endereço interno');
    await expect(assertPublicHttpUrl('https://localhost/anuncio')).rejects.toThrow('endereço interno');
    await expect(assertPublicHttpUrl('file:///tmp/anuncio.html')).rejects.toThrow('http ou https');
  });
});
