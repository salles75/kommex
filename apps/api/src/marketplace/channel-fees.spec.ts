import { mercadoLivreFeeFromPayload, mercadoLivrePublishedFee, shopeePublishedFee } from './channel-fees';

describe('channel fees', () => {
  it('applies the published Shopee CNPJ bands', () => {
    expect(shopeePublishedFee('50')).toMatchObject({
      percent: '20.00',
      percentAmount: '10.00',
      fixedAmount: '4.50',
      feeAmount: '14.50',
      receives: '35.50',
      shippingSubsidy: '20.00',
    });
    expect(shopeePublishedFee('8')).toMatchObject({
      percentAmount: '1.60',
      fixedAmount: '4.00',
      feeAmount: '5.60',
      receives: '2.40',
    });
    expect(shopeePublishedFee('9')).toMatchObject({ fixedAmount: '4.50', feeAmount: '6.30' });
    expect(shopeePublishedFee('80')).toMatchObject({
      percent: '14.00',
      percentAmount: '11.20',
      fixedAmount: '16.00',
      feeAmount: '27.20',
      shippingSubsidy: '30.00',
    });
    expect(shopeePublishedFee('150')).toMatchObject({ fixedAmount: '20.00', feeAmount: '41.00', shippingSubsidy: '30.00' });
    expect(shopeePublishedFee('250')).toMatchObject({ fixedAmount: '26.00', feeAmount: '61.00', shippingSubsidy: '40.00' });
    expect(shopeePublishedFee('500')).toMatchObject({ percentAmount: '70.00', feeAmount: '96.00', receives: '404.00' });
  });

  it('uses one published Mercado Livre percent for each listing type', () => {
    expect(mercadoLivrePublishedFee('10', 'gold_special')).toMatchObject({
      percent: '14.00',
      percentMax: null,
      fixedAmount: '5.00',
      feeAmount: '6.40',
      feeAmountMax: null,
      receives: '3.60',
      receivesMax: null,
    });
    expect(mercadoLivrePublishedFee('100', 'gold_special')).toMatchObject({
      fixedAmount: '0.00',
      feeAmount: '14.00',
      receives: '86.00',
      receivesMax: null,
    });
    expect(mercadoLivrePublishedFee('100', 'gold_pro')).toMatchObject({
      percent: '19.00',
      feeAmount: '19.00',
      receives: '81.00',
      receivesMax: null,
    });
    expect(mercadoLivrePublishedFee('50', 'gold_special')).toMatchObject({
      fixedAmount: null,
      feeAmount: '7.00',
      receives: '43.00',
      receivesMax: null,
    });
    expect(mercadoLivrePublishedFee('10', 'free')).toMatchObject({
      percent: '0.00',
      feeAmount: '0.00',
      receives: '10.00',
      receivesMax: null,
    });
  });

  it('reads the Mercado Livre sale fee for the chosen listing type', () => {
    const quote = mercadoLivreFeeFromPayload(
      [
        {
          listing_type_id: 'gold_special',
          sale_fee_amount: 16.5,
          sale_fee_details: { percentage_fee: 11, fixed_fee: 5.5 },
        },
        {
          listing_type_id: 'gold_pro',
          sale_fee_amount: 22,
          sale_fee_details: { percentage_fee: 16.5, fixed_fee: 5.5 },
        },
      ],
      '100',
      'gold_pro',
    );
    expect(quote).toMatchObject({
      percent: '16.50',
      percentAmount: '16.50',
      fixedAmount: '5.50',
      feeAmount: '22.00',
      receives: '78.00',
    });
  });
});
