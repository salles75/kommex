import type { MarketplaceChannel, MarketplaceFeeQuote } from '@kommex/contracts';
import Decimal from 'decimal.js';

import { money, toDecimal } from '../common/numeric';

const SHOPEE_SOURCE =
  'Tabela publicada da Shopee para vendedor CNPJ, vigente desde 1º de outubro de 2026. A comissão já inclui a taxa de transação e incide só no preço do item.';

export function shopeePublishedFee(priceInput: string): MarketplaceFeeQuote {
  const price = money(toDecimal(priceInput.replace(',', '.')));
  const belowNine = price.lessThan(9);
  const percent = price.lessThanOrEqualTo('79.99') ? new Decimal(20) : new Decimal(14);
  const fixed = belowNine
    ? money(price.div(2))
    : price.lessThanOrEqualTo('79.99')
      ? money('4.50')
      : price.lessThanOrEqualTo('99.99')
        ? money(16)
        : price.lessThanOrEqualTo('199.99')
          ? money(20)
          : money(26);
  const subsidy = price.lessThanOrEqualTo('79.99') ? money(20) : price.lessThanOrEqualTo('199.99') ? money(30) : money(40);
  const percentAmount = money(price.mul(percent).div(100));
  const fee = money(percentAmount.plus(fixed));
  return {
    channel: 'SHOPEE',
    price: price.toFixed(2),
    percent: percent.toFixed(2),
    percentMax: null,
    percentAmount: percentAmount.toFixed(2),
    percentAmountMax: null,
    fixedAmount: fixed.toFixed(2),
    feeAmount: fee.toFixed(2),
    feeAmountMax: null,
    receives: money(price.minus(fee)).toFixed(2),
    receivesMax: null,
    shippingSubsidy: subsidy.toFixed(2),
    cost: null,
    profit: null,
    belowCost: false,
    source: SHOPEE_SOURCE,
    notice: belowNine
      ? 'Abaixo de R$ 9,00, a taxa fixa publicada é metade do preço do item, no lugar de R$ 4,50.'
      : 'O subsídio de frete é o valor que a Shopee publica para o programa de frete. Ele fica fora do valor que o vendedor recebe pelo item. O subsídio Pix também permanece de fora desse valor.',
  };
}

const ML_SOURCE =
  'Clássico usa 14% e Premium usa 19%, o maior percentual publicado pelo Mercado Livre para o tipo. Abaixo de R$ 12,50 o custo fixo é metade do preço. Acima de R$ 79 não há custo fixo.';

export function mercadoLivrePublishedFee(priceInput: string, listingType: string): MarketplaceFeeQuote {
  const price = money(toDecimal(priceInput.replace(',', '.')));
  const premium = listingType === 'gold_pro';
  const free = listingType === 'free';
  const percent = free ? new Decimal(0) : premium ? new Decimal(19) : new Decimal(14);
  const belowFloor = price.lessThan('12.50');
  const aboveCeiling = price.greaterThan('79');
  const fixed = free || aboveCeiling ? money(0) : belowFloor ? money(price.div(2)) : null;
  const side = feeSide(price, percent, fixed);
  const middleBand = !free && fixed == null;
  return {
    channel: 'MERCADO_LIVRE',
    price: price.toFixed(2),
    percent: percent.toFixed(2),
    percentMax: null,
    percentAmount: side.percentAmount.toFixed(2),
    percentAmountMax: null,
    fixedAmount: fixed ? fixed.toFixed(2) : null,
    feeAmount: side.fee.toFixed(2),
    feeAmountMax: null,
    receives: side.receives.toFixed(2),
    receivesMax: null,
    shippingSubsidy: null,
    cost: null,
    profit: null,
    belowCost: false,
    source: ML_SOURCE,
    notice: free
      ? 'Anúncio grátis não cobra tarifa de venda. A cota é limitada e a exposição é a menor.'
      : middleBand
        ? 'Entre R$ 12,50 e R$ 79 o Mercado Livre cobra um custo fixo a mais, conforme peso e envio. Este valor conta a porcentagem. O custo fixo entra quando a conta conectada devolve a tarifa.'
        : 'Com a conta do Mercado Livre conectada, este percentual é trocado pelo valor da categoria, do tipo de anúncio e do envio.',
  };
}

function feeSide(
  price: Decimal,
  percent: Decimal,
  fixed: Decimal | null,
): { percentAmount: Decimal; fee: Decimal; receives: Decimal } {
  const percentAmount = money(price.mul(percent).div(100));
  const fee = fixed ? money(percentAmount.plus(fixed)) : percentAmount;
  return { percentAmount, fee, receives: money(price.minus(fee)) };
}

export function mercadoLivreFeeFromPayload(
  payload: unknown,
  priceInput: string,
  listingType: string,
): MarketplaceFeeQuote | null {
  const rows = flatten(payload);
  const match =
    rows.find((row) => readString(row, 'listing_type_id') === listingType) ??
    rows.find((row) => readString(row, 'listing_type_id') != null) ??
    null;
  if (!match) return null;
  const price = money(toDecimal(priceInput.replace(',', '.')));
  const fee = readMoney(match, 'sale_fee_amount');
  const details = match.sale_fee_details;
  const detail = details && typeof details === 'object' ? (details as Record<string, unknown>) : {};
  const percent = readDecimal(detail, 'percentage_fee');
  const fixed = readMoney(detail, 'fixed_fee');
  const percentAmount = percent ? money(price.mul(percent).div(100)) : null;
  return {
    channel: 'MERCADO_LIVRE',
    price: price.toFixed(2),
    percent: percent ? percent.toFixed(2) : null,
    percentMax: null,
    percentAmount: percentAmount ? percentAmount.toFixed(2) : null,
    percentAmountMax: null,
    fixedAmount: fixed ? fixed.toFixed(2) : null,
    feeAmount: fee ? fee.toFixed(2) : null,
    feeAmountMax: null,
    receives: fee ? money(price.minus(fee)).toFixed(2) : null,
    receivesMax: null,
    shippingSubsidy: null,
    cost: null,
    profit: null,
    belowCost: false,
    source:
      'Consulta de custos por vender do Mercado Livre, com o preço, a categoria, o tipo de anúncio e o envio informados.',
    notice:
      fee == null
        ? 'O Mercado Livre não devolveu o valor da tarifa para esta combinação.'
        : 'O total é o sale_fee_amount devolvido pelo Mercado Livre. A porcentagem e a taxa fixa são o detalhe dessa mesma resposta.',
  };
}

function flatten(payload: unknown): Array<Record<string, unknown>> {
  const list = Array.isArray(payload) ? payload : [];
  const flat = list.length === 1 && Array.isArray(list[0]) ? list[0] : list;
  return flat.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object');
}

function readString(row: Record<string, unknown>, key: string): string | null {
  const value = row[key];
  return typeof value === 'string' ? value : null;
}

function readDecimal(row: Record<string, unknown>, key: string): Decimal | null {
  const value = row[key];
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  try {
    return toDecimal(value);
  } catch {
    return null;
  }
}

function readMoney(row: Record<string, unknown>, key: string): Decimal | null {
  const value = readDecimal(row, key);
  return value ? money(value) : null;
}

export function emptyFee(channel: MarketplaceChannel, price: string, notice: string): MarketplaceFeeQuote {
  return {
    channel,
    price,
    percent: null,
    percentMax: null,
    percentAmount: null,
    percentAmountMax: null,
    fixedAmount: null,
    feeAmount: null,
    feeAmountMax: null,
    receives: null,
    receivesMax: null,
    shippingSubsidy: null,
    cost: null,
    profit: null,
    belowCost: false,
    source: '',
    notice,
  };
}
