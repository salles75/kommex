import 'server-only';

import { hash } from 'argon2';

import { isPlanTier, type PlanTier } from '@/lib/plans/pricing';

import { PanelError, query } from './core';
import { database } from './db';
import { isUuid } from './functions';

export type CompanyStatusFilter = 'all' | 'active' | 'inactive';
export type CompanyPlanFilter = 'all' | 'none' | PlanTier;

export type CompanyFilters = {
  search: string;
  status: CompanyStatusFilter;
  plan: CompanyPlanFilter;
};

export function readCompanyFilters(params: { q?: string; status?: string; plano?: string }): CompanyFilters {
  const status = params.status === 'active' || params.status === 'inactive' ? params.status : 'all';
  const plan = params.plano === 'none' || isPlanTier(params.plano) ? params.plano : 'all';
  return { search: (params.q ?? '').trim().slice(0, 120), status, plan: plan as CompanyPlanFilter };
}

export type CompanyRow = {
  id: string;
  name: string;
  slug: string;
  active: boolean;
  city: string | null;
  state: string | null;
  accounts: number;
  owner_name: string | null;
  owner_email: string | null;
  plan_tier: PlanTier | null;
  created_at: string;
};

export async function listCompanies(filters: CompanyFilters): Promise<CompanyRow[]> {
  const term = filters.search.toLowerCase();
  return query<CompanyRow>(
    `SELECT o.id, o.name, o.slug, o.active, o.city, o.state, o.created_at::text,
            (SELECT count(*)::int FROM organization_memberships m
              WHERE m.organization_id = o.id AND m.deleted_at IS NULL) AS accounts,
            owner.name AS owner_name,
            owner.email AS owner_email,
            s.plan_tier
     FROM organizations o
     LEFT JOIN platform_subscriptions s ON s.organization_id = o.id
     LEFT JOIN LATERAL (
       SELECT u.name, u.email
       FROM organization_memberships m
       INNER JOIN users u ON u.id = m.user_id
       WHERE m.organization_id = o.id AND m.role = 'OWNER' AND m.deleted_at IS NULL AND u.deleted_at IS NULL
       ORDER BY m.created_at
       LIMIT 1
     ) owner ON true
     WHERE o.deleted_at IS NULL
       AND ($1 = '' OR lower(o.name) LIKE '%' || $1 || '%' OR lower(o.slug) LIKE '%' || $1 || '%'
            OR lower(coalesce(owner.email, '')) LIKE '%' || $1 || '%')
       AND ($2 = 'all' OR ($2 = 'active') = o.active)
       AND ($3 = 'all' OR ($3 = 'none' AND s.plan_tier IS NULL) OR s.plan_tier = $3)
     ORDER BY o.name`,
    [term, filters.status, filters.plan],
  );
}

export type PlatformOverview = {
  total: number;
  active: number;
  inactive: number;
  byPlan: Record<PlanTier | 'none', number>;
};

export async function platformOverview(): Promise<PlatformOverview> {
  const rows = await query<{ plan_tier: PlanTier | null; active: boolean; count: number }>(
    `SELECT s.plan_tier, o.active, count(*)::int AS count
     FROM organizations o
     LEFT JOIN platform_subscriptions s ON s.organization_id = o.id
     WHERE o.deleted_at IS NULL
     GROUP BY s.plan_tier, o.active`,
  );
  const overview: PlatformOverview = {
    total: 0,
    active: 0,
    inactive: 0,
    byPlan: { prata: 0, ouro: 0, diamante: 0, none: 0 },
  };
  for (const row of rows) {
    overview.total += row.count;
    if (row.active) overview.active += row.count;
    else overview.inactive += row.count;
    overview.byPlan[row.plan_tier ?? 'none'] += row.count;
  }
  return overview;
}

export async function companyPlan(organizationId: string): Promise<PlanTier | null> {
  const rows = await query<{ plan_tier: PlanTier }>(
    `SELECT plan_tier FROM platform_subscriptions WHERE organization_id = $1`,
    [organizationId],
  );
  return rows[0]?.plan_tier ?? null;
}

/** Desativar não apaga nada: a empresa só deixa de entrar e as sessões abertas caem. */
export async function setCompanyActive(organizationId: string, active: boolean): Promise<void> {
  if (!isUuid(organizationId)) throw new PanelError('Empresa inválida.');
  const rows = await query<{ id: string }>(
    `UPDATE organizations
     SET active = $2, updated_at = now(), version = version + 1
     WHERE id = $1 AND deleted_at IS NULL
     RETURNING id`,
    [organizationId, active],
  );
  if (!rows[0]) throw new PanelError('Empresa não encontrada.');
}

export async function setCompanyPlan(organizationId: string, tier: string): Promise<void> {
  if (!isUuid(organizationId)) throw new PanelError('Empresa inválida.');
  if (tier === '') {
    await query(`DELETE FROM platform_subscriptions WHERE organization_id = $1`, [organizationId]);
    return;
  }
  if (!isPlanTier(tier)) throw new PanelError('Escolha um plano válido.');
  const found = await query<{ id: string }>(
    `SELECT id FROM organizations WHERE id = $1 AND deleted_at IS NULL`,
    [organizationId],
  );
  if (!found[0]) throw new PanelError('Empresa não encontrada.');
  await query(
    `INSERT INTO platform_subscriptions (organization_id, plan_tier)
     VALUES ($1, $2)
     ON CONFLICT (organization_id) DO UPDATE SET plan_tier = EXCLUDED.plan_tier, updated_at = now()`,
    [organizationId, tier],
  );
}

export async function resetOwnerPassword(organizationId: string, password: string, confirm: string): Promise<void> {
  if (!isUuid(organizationId)) throw new PanelError('Empresa inválida.');
  if (password.length < 8) throw new PanelError('A senha precisa ter pelo menos 8 caracteres.');
  if (password.length > 200) throw new PanelError('Use uma senha com até 200 caracteres.');
  if (password !== confirm) throw new PanelError('As duas senhas não conferem.');
  const passwordHash = await hash(password);
  const result = await database().query(
    `UPDATE users u
     SET password_hash = $2, updated_at = now(), version = u.version + 1
     FROM (
       SELECT m.user_id
       FROM organization_memberships m
       INNER JOIN organizations o ON o.id = m.organization_id AND o.deleted_at IS NULL
       WHERE m.organization_id = $1 AND m.role = 'OWNER' AND m.deleted_at IS NULL
       ORDER BY m.created_at
       LIMIT 1
     ) owner
     WHERE u.id = owner.user_id AND u.deleted_at IS NULL`,
    [organizationId, passwordHash],
  );
  if (!result.rowCount) throw new PanelError('Esta empresa ainda não tem proprietário para redefinir a senha.');
}
