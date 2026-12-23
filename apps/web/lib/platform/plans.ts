import 'server-only';

import {
  PLAN_TIERS,
  validatePlan,
  type Discount,
  type DiscountKind,
  type PlanDraft,
  type PlanTier,
} from '@/lib/plans/pricing';

import { PanelError, query } from './core';
import { database } from './db';

type PlanRow = {
  tier: PlanTier;
  description: string;
  features: string[];
  monthly_price: string | null;
  annual_price: string | null;
  monthly_discount_kind: DiscountKind | null;
  monthly_discount_value: string | null;
  annual_discount_kind: DiscountKind | null;
  annual_discount_value: string | null;
  featured: boolean;
  active: boolean;
};

function discountOf(kind: DiscountKind | null, value: string | null): Discount {
  return kind && value !== null ? { kind, value } : null;
}

function fromRow(row: PlanRow): PlanDraft {
  return {
    tier: row.tier,
    description: row.description,
    features: row.features,
    monthly: { price: row.monthly_price, discount: discountOf(row.monthly_discount_kind, row.monthly_discount_value) },
    annual: { price: row.annual_price, discount: discountOf(row.annual_discount_kind, row.annual_discount_value) },
    featured: row.featured,
    active: row.active,
  };
}

const ORDER = `array_position(ARRAY['prata', 'ouro', 'diamante']::varchar[], tier)`;

export async function listPlans(): Promise<PlanDraft[]> {
  const rows = await query<PlanRow>(`SELECT * FROM platform_plans ORDER BY ${ORDER}`);
  return rows.map(fromRow);
}

export async function activePlans(): Promise<PlanDraft[]> {
  const rows = await query<PlanRow>(`SELECT * FROM platform_plans WHERE active ORDER BY ${ORDER}`);
  return rows.map(fromRow);
}

export async function savePlan(plan: PlanDraft): Promise<void> {
  if (!PLAN_TIERS.includes(plan.tier)) throw new PanelError('Plano inválido.');
  const errors = Object.values(validatePlan(plan));
  if (errors.length) throw new PanelError(errors[0]!);
  const client = await database().connect();
  try {
    await client.query('BEGIN');
    if (plan.featured) {
      await client.query(`UPDATE platform_plans SET featured = false, updated_at = now() WHERE featured AND tier <> $1`, [
        plan.tier,
      ]);
    }
    const updated = await client.query(
      `UPDATE platform_plans
       SET description = $2,
           features = $3::text[],
           monthly_price = $4,
           annual_price = $5,
           monthly_discount_kind = $6,
           monthly_discount_value = $7,
           annual_discount_kind = $8,
           annual_discount_value = $9,
           featured = $10,
           active = $11,
           updated_at = now()
       WHERE tier = $1`,
      [
        plan.tier,
        plan.description,
        plan.features,
        plan.monthly.price,
        plan.annual.price,
        plan.monthly.discount?.kind ?? null,
        plan.monthly.discount?.value ?? null,
        plan.annual.discount?.kind ?? null,
        plan.annual.discount?.value ?? null,
        plan.featured,
        plan.active,
      ],
    );
    if (!updated.rowCount) throw new PanelError('Plano não encontrado. Aplique as migrations da nuvem.');
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    if (error instanceof PanelError) throw error;
    if (typeof error === 'object' && error !== null && (error as { code?: string }).code === '23514') {
      throw new PanelError('O banco recusou os valores. Confira preços e descontos.');
    }
    throw error;
  } finally {
    client.release();
  }
}
