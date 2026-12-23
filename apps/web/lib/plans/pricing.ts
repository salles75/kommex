import Decimal from 'decimal.js';

export const PLAN_TIERS = ['prata', 'ouro', 'diamante'] as const;
export type PlanTier = (typeof PLAN_TIERS)[number];

export const PLAN_NAMES: Record<PlanTier, string> = {
  prata: 'Prata',
  ouro: 'Ouro',
  diamante: 'Diamante',
};

export function isPlanTier(value: unknown): value is PlanTier {
  return typeof value === 'string' && (PLAN_TIERS as readonly string[]).includes(value);
}

export type DiscountKind = 'percent' | 'amount';
export type Discount = { kind: DiscountKind; value: string } | null;
export type PeriodPrice = { price: string | null; discount: Discount };
export type BillingPeriod = 'monthly' | 'annual';

export type PlanDraft = {
  tier: PlanTier;
  description: string;
  features: string[];
  monthly: PeriodPrice;
  annual: PeriodPrice;
  featured: boolean;
  active: boolean;
};

export type PriceBreakdown = {
  original: string;
  discount: string;
  final: string;
  hasDiscount: boolean;
};

const MONEY_MAX = new Decimal('9999999999.99');
const MONEY_PATTERN = /^\d{1,10}(?:[.,]\d{1,2})?$/;
const GROUPED_PATTERN = /^\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$/;

/** Aceita "49,90", "49.90", "1.234,56" e "1234". Devolve "1234.56" ou null. */
export function parseMoney(raw: string): string | null {
  const text = raw.trim().replace(/^R\$\s*/i, '').replace(/\s/g, '');
  if (!text) return null;
  let normalized: string;
  if (GROUPED_PATTERN.test(text)) normalized = text.replace(/\./g, '').replace(',', '.');
  else if (MONEY_PATTERN.test(text)) normalized = text.replace(',', '.');
  else return null;
  const value = new Decimal(normalized);
  if (value.isNegative() || value.greaterThan(MONEY_MAX)) return null;
  return value.toFixed(2, Decimal.ROUND_HALF_UP);
}

export function priceBreakdown(price: string, discount: Discount): PriceBreakdown {
  const original = new Decimal(price);
  let off = new Decimal(0);
  if (discount) {
    const value = new Decimal(discount.value);
    off =
      discount.kind === 'percent'
        ? original.times(value).dividedBy(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
        : value;
    if (off.greaterThan(original)) off = original;
  }
  const final = original.minus(off);
  return {
    original: original.toFixed(2),
    discount: off.toFixed(2),
    final: final.toFixed(2),
    hasDiscount: off.greaterThan(0),
  };
}

/** "1234.5" vira "R$ 1.234,50" sem passar por número de ponto flutuante. */
export function formatBRL(value: string): string {
  const fixed = new Decimal(value).toFixed(2, Decimal.ROUND_HALF_UP);
  const negative = fixed.startsWith('-');
  const [whole = '0', cents = '00'] = fixed.replace('-', '').split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${negative ? '-' : ''}R$ ${grouped},${cents}`;
}

export function formatDiscount(discount: Discount): string {
  if (!discount) return '';
  if (discount.kind === 'amount') return `${formatBRL(discount.value)} off`;
  const value = new Decimal(discount.value);
  return `${value.toDecimalPlaces(2).toString().replace('.', ',')}% off`;
}

export function periodsOf(plan: Pick<PlanDraft, 'monthly' | 'annual'>): BillingPeriod[] {
  const periods: BillingPeriod[] = [];
  if (plan.monthly.price !== null) periods.push('monthly');
  if (plan.annual.price !== null) periods.push('annual');
  return periods;
}

export type PlanErrors = Partial<
  Record<
    | 'description'
    | 'features'
    | 'monthlyPrice'
    | 'annualPrice'
    | 'monthlyDiscount'
    | 'annualDiscount'
    | 'active',
    string
  >
>;

function discountError(period: PeriodPrice, label: string): string | undefined {
  if (!period.discount) return undefined;
  if (period.price === null) return `Informe o preço ${label} antes do desconto.`;
  const value = new Decimal(period.discount.value);
  if (value.isNegative()) return 'O desconto não pode ser negativo.';
  if (value.isZero()) return 'Informe um desconto maior que zero ou desligue o desconto.';
  if (period.discount.kind === 'percent' && value.greaterThan(100)) {
    return 'O desconto em % vai até 100.';
  }
  if (period.discount.kind === 'amount' && value.greaterThan(new Decimal(period.price))) {
    return 'O desconto não pode ser maior que o preço.';
  }
  return undefined;
}

export function validatePlan(plan: PlanDraft): PlanErrors {
  const errors: PlanErrors = {};
  if (plan.description.length > 400) errors.description = 'Use até 400 caracteres.';
  if (plan.features.length > 20) errors.features = 'Use até 20 recursos.';
  else if (plan.features.some((feature) => feature.length > 120)) {
    errors.features = 'Cada recurso pode ter até 120 caracteres.';
  }
  for (const [key, period] of [
    ['monthlyPrice', plan.monthly],
    ['annualPrice', plan.annual],
  ] as const) {
    if (period.price !== null && new Decimal(period.price).isNegative()) {
      errors[key] = 'O preço não pode ser negativo.';
    }
  }
  const monthly = discountError(plan.monthly, 'mensal');
  if (monthly) errors.monthlyDiscount = monthly;
  const annual = discountError(plan.annual, 'anual');
  if (annual) errors.annualDiscount = annual;
  if (plan.active && plan.monthly.price === null && plan.annual.price === null) {
    errors.active = 'Para ativar, informe o preço mensal ou o anual.';
  }
  if (plan.active && !plan.description.trim()) {
    errors.description = 'Para ativar, escreva a descrição do plano.';
  }
  return errors;
}

/** Lê o formulário do plano. Valor que não é dinheiro válido vira erro, não zero. */
export function readPlanForm(
  tier: PlanTier,
  read: (key: string) => string,
  checked: (key: string) => boolean,
): { draft: PlanDraft; errors: PlanErrors } {
  const errors: PlanErrors = {};
  const period = (prefix: 'monthly' | 'annual'): PeriodPrice => {
    const rawPrice = read(`${prefix}Price`);
    const price = rawPrice ? parseMoney(rawPrice) : null;
    if (rawPrice && price === null) errors[`${prefix}Price`] = 'Use um valor como 49,90.';
    let discount: Discount = null;
    if (checked(`${prefix}DiscountOn`)) {
      const kind: DiscountKind = read(`${prefix}DiscountKind`) === 'amount' ? 'amount' : 'percent';
      const rawValue = read(`${prefix}DiscountValue`);
      const value = parseMoney(rawValue);
      if (value === null) errors[`${prefix}Discount`] = 'Informe o desconto, como 10 ou 15,50.';
      else discount = { kind, value };
    }
    return { price, discount };
  };
  const draft: PlanDraft = {
    tier,
    description: read('description').trim(),
    features: read('features')
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean),
    monthly: period('monthly'),
    annual: period('annual'),
    featured: checked('featured'),
    active: checked('active'),
  };
  return { draft, errors: { ...validatePlan(draft), ...errors } };
}
