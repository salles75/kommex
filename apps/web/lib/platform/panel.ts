import 'server-only';

import { permissionSchema } from '@kommex/contracts';
import { hash, verify } from 'argon2';
import type { PoolClient } from 'pg';

import { database, isAuthFailure, isMissingRelation, isUniqueViolation } from './db';
import { STORE_FUNCTIONS, companySlug, functionByRole, isUuid } from './functions';

export class PanelError extends Error {
  constructor(message: string) {
    super(message);
  }
}

function text(value: FormDataEntryValue | null): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function readText(form: FormData, key: string): string {
  return text(form.get(key));
}

async function query<T extends Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  try {
    const result = await database().query<T>(sql, params);
    return result.rows;
  } catch (error) {
    if (isMissingRelation(error)) {
      throw new PanelError(
        'A nuvem ainda não tem a tabela deste painel. Suba a API uma vez com SYNC_DATABASE_URL para aplicar as migrations.',
      );
    }
    if (isAuthFailure(error)) {
      throw new PanelError('A nuvem recusou a senha configurada em PLATFORM_DATABASE_URL.');
    }
    throw error;
  }
}

const failures = new Map<string, { count: number; until: number }>();

function systemOwnerEmail(): string {
  return process.env.PLATFORM_OWNER_EMAIL?.trim().toLowerCase() ?? '';
}

export async function ensureSystemOwner(): Promise<void> {
  const email = systemOwnerEmail();
  const password = process.env.PLATFORM_OWNER_PASSWORD ?? '';
  if (!email || password.length < 8) {
    throw new PanelError('O proprietário do sistema não está configurado.');
  }
  const existing = await query<{ id: string }>(`SELECT id FROM platform_operators LIMIT 1`);
  if (existing.length) return;
  await database().query(
    `INSERT INTO platform_operators (name, email, password_hash) VALUES ($1, $2, $3)`,
    ['Proprietário do sistema', email, await hash(password)],
  );
}

export async function authenticateOperator(email: string, password: string): Promise<string> {
  const normalized = email.toLowerCase();
  const blocked = failures.get(normalized);
  if (blocked && blocked.until > Date.now()) {
    throw new PanelError('E-mail ou senha não conferem.');
  }
  const owner = systemOwnerEmail();
  const rows =
    owner && normalized === owner
      ? await query<{ id: string; password_hash: string; active: boolean }>(
          `SELECT id, password_hash, active FROM platform_operators WHERE email = $1 LIMIT 1`,
          [normalized],
        )
      : [];
  const operator = rows[0];
  const valid = Boolean(operator?.active) && (await verify(operator?.password_hash ?? '', password).catch(() => false));
  if (!valid || !operator) {
    const next = (blocked?.count ?? 0) + 1;
    failures.set(normalized, { count: next, until: next >= 5 ? Date.now() + 15 * 60 * 1000 : 0 });
    throw new PanelError('E-mail ou senha não conferem.');
  }
  failures.delete(normalized);
  return operator.id;
}

export async function assertSystemSession(operatorId: string): Promise<boolean> {
  const owner = systemOwnerEmail();
  if (!owner || !isUuid(operatorId)) return false;
  const rows = await query<{ email: string; active: boolean }>(
    `SELECT email, active FROM platform_operators WHERE id = $1 LIMIT 1`,
    [operatorId],
  );
  return Boolean(rows[0]?.active && rows[0].email === owner);
}

export type OrganizationRow = {
  id: string;
  name: string;
  slug: string;
  active: boolean;
  city: string | null;
  state: string | null;
  accounts: number;
  owner_name: string | null;
  owner_email: string | null;
};

export async function listOrganizations(search = ''): Promise<OrganizationRow[]> {
  const term = search.trim().toLowerCase();
  return query<OrganizationRow>(
    `SELECT o.id, o.name, o.slug, o.active, o.city, o.state,
            (SELECT count(*)::int FROM organization_memberships m
              WHERE m.organization_id = o.id AND m.deleted_at IS NULL) AS accounts,
            owner.name AS owner_name,
            owner.email AS owner_email
     FROM organizations o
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
     ORDER BY o.name`,
    [term],
  );
}

function assertCompanyAccess(input: {
  company: string;
  email: string;
  password: string;
  passwordRequired: boolean;
  currentEmail?: string;
}): void {
  if (input.company.length < 2) throw new PanelError('Informe o nome da empresa.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email)) throw new PanelError('Informe um e-mail válido.');
  if (input.passwordRequired && input.password.length < 8) {
    throw new PanelError('A senha precisa ter pelo menos 8 caracteres.');
  }
  if (!input.passwordRequired && input.password && input.password.length < 8) {
    throw new PanelError('A senha precisa ter pelo menos 8 caracteres.');
  }
  const email = input.email.toLowerCase();
  if (email === systemOwnerEmail() && email !== input.currentEmail?.toLowerCase()) {
    throw new PanelError('Este e-mail é o do proprietário do sistema.');
  }
}

export async function createTenant(input: {
  company: string;
  email: string;
  password: string;
}): Promise<string> {
  const company = input.company.trim();
  const email = input.email.trim().toLowerCase();
  assertCompanyAccess({ company, email, password: input.password, passwordRequired: true });
  const client = await database().connect();
  try {
    await client.query('BEGIN');
    const created = await client.query<{ id: string }>(
      `INSERT INTO organizations (name, slug) VALUES ($1, $2) RETURNING id`,
      [company, companySlug(company)],
    );
    const id = created.rows[0]!.id;
    await client.query(`INSERT INTO branches (organization_id, name) VALUES ($1, 'Matriz')`, [id]);
    const role = await client.query<{ id: string }>(
      `INSERT INTO organization_roles (organization_id, name, permissions, protected, active)
       VALUES ($1, 'Proprietário', $2::text[], true, true) RETURNING id`,
      [id, permissionSchema.options],
    );
    const user = await client.query<{ id: string }>(
      `INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3) RETURNING id`,
      [company, email, await hash(input.password)],
    );
    await client.query(
      `INSERT INTO organization_memberships (organization_id, user_id, role, role_id, active)
       VALUES ($1, $2, 'OWNER', $3, true)`,
      [id, user.rows[0]!.id, role.rows[0]!.id],
    );
    await client.query('COMMIT');
    return id;
  } catch (error) {
    await client.query('ROLLBACK');
    if (isUniqueViolation(error)) throw new PanelError('Já existe uma empresa ou um e-mail igual a este.');
    if (isMissingRelation(error)) {
      throw new PanelError('A nuvem ainda não tem as tabelas da loja. Suba a API uma vez com SYNC_DATABASE_URL.');
    }
    throw error;
  } finally {
    client.release();
  }
}

export type AccountRow = {
  id: string;
  name: string;
  email: string;
  role: string;
  role_name: string | null;
  active: boolean;
};

export async function listAccounts(organizationId: string): Promise<AccountRow[]> {
  return query<AccountRow>(
    `SELECT u.id, u.name, u.email, m.role, r.name AS role_name, (u.active AND m.active) AS active
     FROM organization_memberships m
     INNER JOIN users u ON u.id = m.user_id
     LEFT JOIN organization_roles r ON r.id = m.role_id
     WHERE m.organization_id = $1 AND m.deleted_at IS NULL AND u.deleted_at IS NULL
     ORDER BY u.name`,
    [organizationId],
  );
}

export type TenantProfile = {
  id: string;
  name: string;
  slug: string;
  active: boolean;
  document: string | null;
  email: string | null;
  phone: string | null;
  city: string | null;
  state: string | null;
  tax_regime: string | null;
};

export async function tenantProfile(organizationId: string): Promise<TenantProfile | null> {
  const rows = await query<TenantProfile>(
    `SELECT id, name, slug, active, document, email, phone, city, state, tax_regime
     FROM organizations WHERE id = $1 AND deleted_at IS NULL`,
    [organizationId],
  );
  return rows[0] ?? null;
}

export type TenantOwner = {
  id: string;
  email: string;
};

export async function tenantOwner(organizationId: string): Promise<TenantOwner | null> {
  const rows = await query<TenantOwner>(
    `SELECT u.id, u.email
     FROM organization_memberships m
     INNER JOIN users u ON u.id = m.user_id
     WHERE m.organization_id = $1 AND m.role = 'OWNER' AND m.deleted_at IS NULL AND u.deleted_at IS NULL
     ORDER BY m.created_at
     LIMIT 1`,
    [organizationId],
  );
  return rows[0] ?? null;
}

export async function updateTenant(input: {
  organizationId: string;
  company: string;
  email: string;
  password: string;
}): Promise<void> {
  if (!isUuid(input.organizationId)) throw new PanelError('Empresa inválida.');
  const company = input.company.trim();
  const email = input.email.trim().toLowerCase();
  const owner = await tenantOwner(input.organizationId);
  assertCompanyAccess({
    company,
    email,
    password: input.password,
    passwordRequired: !owner,
    currentEmail: owner?.email,
  });
  const client = await database().connect();
  try {
    await client.query('BEGIN');
    const org = await client.query(
      `UPDATE organizations
       SET name = $2, updated_at = now(), version = version + 1
       WHERE id = $1 AND deleted_at IS NULL
       RETURNING id`,
      [input.organizationId, company],
    );
    if (!org.rows[0]) throw new PanelError('Empresa não encontrada.');
    if (owner) {
      const passwordHash = input.password ? await hash(input.password) : null;
      const updated = await client.query(
        `UPDATE users
         SET email = $2,
             password_hash = COALESCE($3, password_hash),
             updated_at = now(),
             version = version + 1
         WHERE id = $1 AND deleted_at IS NULL
         RETURNING id`,
        [owner.id, email, passwordHash],
      );
      if (!updated.rows[0]) throw new PanelError('Conta não encontrada.');
    } else {
      const roleId = await ownerRoleId(client, input.organizationId);
      const user = await client.query<{ id: string }>(
        `INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3) RETURNING id`,
        [company, email, await hash(input.password)],
      );
      await client.query(
        `INSERT INTO organization_memberships (organization_id, user_id, role, role_id, active)
         VALUES ($1, $2, 'OWNER', $3, true)`,
        [input.organizationId, user.rows[0]!.id, roleId],
      );
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    if (error instanceof PanelError) throw error;
    if (isUniqueViolation(error)) throw new PanelError('Já existe uma empresa ou um e-mail igual a este.');
    throw error;
  } finally {
    client.release();
  }
}

async function ownerRoleId(client: PoolClient, organizationId: string): Promise<string> {
  const found = await client.query<{ id: string }>(
    `SELECT id FROM organization_roles WHERE organization_id = $1 AND protected LIMIT 1`,
    [organizationId],
  );
  if (found.rows[0]) return found.rows[0].id;
  const created = await client.query<{ id: string }>(
    `INSERT INTO organization_roles (organization_id, name, permissions, protected, active)
     VALUES ($1, 'Proprietário', $2::text[], true, true)
     RETURNING id`,
    [organizationId, permissionSchema.options],
  );
  return created.rows[0]!.id;
}

async function functionRoleId(client: PoolClient, organizationId: string, role: string): Promise<string> {
  const fn = functionByRole(role);
  if (!fn) throw new PanelError('Escolha a função da conta.');
  const found = await client.query<{ id: string }>(
    `SELECT id FROM organization_roles
     WHERE organization_id = $1 AND lower(name) = lower($2) AND NOT protected
     LIMIT 1`,
    [organizationId, fn.name],
  );
  if (found.rows[0]) {
    await client.query(
      `UPDATE organization_roles
       SET permissions = $2::text[], active = true, updated_at = now(), version = version + 1
       WHERE id = $1`,
      [found.rows[0].id, fn.permissions],
    );
    return found.rows[0].id;
  }
  const created = await client.query<{ id: string }>(
    `INSERT INTO organization_roles (organization_id, name, permissions, protected, active)
     VALUES ($1, $2, $3::text[], false, true)
     RETURNING id`,
    [organizationId, fn.name, fn.permissions],
  );
  return created.rows[0]!.id;
}

async function assertKeepsOwner(
  client: PoolClient,
  organizationId: string,
  userId: string,
  nextRole: string,
): Promise<void> {
  if (nextRole === 'OWNER') return;
  const found = await client.query(
    `SELECT u.id
     FROM organization_memberships m
     INNER JOIN users u ON u.id = m.user_id
     WHERE m.organization_id = $1 AND m.role = 'OWNER' AND m.active AND m.deleted_at IS NULL
       AND u.active AND u.deleted_at IS NULL AND u.id <> $2`,
    [organizationId, userId],
  );
  if (!found.rows.length) {
    const current = await client.query(
      `SELECT 1 AS id FROM organization_memberships
       WHERE organization_id = $1 AND user_id = $2 AND role = 'OWNER' AND deleted_at IS NULL`,
      [organizationId, userId],
    );
    if (current.rows.length) throw new PanelError('A empresa precisa de pelo menos um proprietário.');
  }
}

export async function createAccount(input: {
  organizationId: string;
  name: string;
  email: string;
  password: string;
  owner: boolean;
  role: string;
}): Promise<void> {
  if (!isUuid(input.organizationId)) throw new PanelError('Empresa inválida.');
  if (input.name.length < 2) throw new PanelError('Informe o nome.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email)) throw new PanelError('Informe um e-mail válido.');
  if (input.password.length < 8) throw new PanelError('A senha precisa ter pelo menos 8 caracteres.');
  const email = input.email.toLowerCase();
  if (email === systemOwnerEmail()) throw new PanelError('Este e-mail é o do proprietário do sistema.');
  const role = input.owner ? 'OWNER' : input.role;
  if (!input.owner && !functionByRole(role)) throw new PanelError('Escolha a função da conta.');
  const client = await database().connect();
  try {
    await client.query('BEGIN');
    const org = await client.query(`SELECT id FROM organizations WHERE id = $1 AND deleted_at IS NULL`, [
      input.organizationId,
    ]);
    if (!org.rows[0]) throw new PanelError('Empresa não encontrada.');
    const passwordHash = await hash(input.password);
    const user = await client.query<{ id: string }>(
      `INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3) RETURNING id`,
      [input.name, email, passwordHash],
    );
    const roleId = input.owner
      ? await ownerRoleId(client, input.organizationId)
      : await functionRoleId(client, input.organizationId, role);
    await client.query(
      `INSERT INTO organization_memberships (organization_id, user_id, role, role_id, active)
       VALUES ($1, $2, $3, $4, true)`,
      [input.organizationId, user.rows[0]!.id, role, roleId],
    );
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    if (error instanceof PanelError) throw error;
    if (isUniqueViolation(error)) throw new PanelError('Já existe uma conta com este e-mail.');
    throw error;
  } finally {
    client.release();
  }
}

export async function updateAccount(input: {
  organizationId: string;
  userId: string;
  name: string;
  email: string;
  password: string;
  owner: boolean;
  role: string;
}): Promise<void> {
  if (!isUuid(input.organizationId) || !isUuid(input.userId)) throw new PanelError('Conta inválida.');
  if (input.name.length < 2) throw new PanelError('Informe o nome.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email)) throw new PanelError('Informe um e-mail válido.');
  if (input.password && input.password.length < 8) throw new PanelError('A senha precisa ter pelo menos 8 caracteres.');
  const email = input.email.toLowerCase();
  if (email === systemOwnerEmail()) throw new PanelError('Este e-mail é o do proprietário do sistema.');
  const role = input.owner ? 'OWNER' : input.role;
  if (!input.owner && !functionByRole(role)) throw new PanelError('Escolha a função da conta.');
  const client = await database().connect();
  try {
    await client.query('BEGIN');
    await assertKeepsOwner(client, input.organizationId, input.userId, role);
    const roleId = input.owner
      ? await ownerRoleId(client, input.organizationId)
      : await functionRoleId(client, input.organizationId, role);
    const passwordHash = input.password ? await hash(input.password) : null;
    const updated = await client.query(
      `UPDATE users
       SET name = $2,
           email = $3,
           password_hash = COALESCE($4, password_hash),
           updated_at = now(),
           version = version + 1
       WHERE id = $1 AND deleted_at IS NULL
       RETURNING id`,
      [input.userId, input.name, email, passwordHash],
    );
    if (!updated.rows[0]) throw new PanelError('Conta não encontrada.');
    const membership = await client.query(
      `UPDATE organization_memberships
       SET role = $3, role_id = $4, updated_at = now(), version = version + 1
       WHERE organization_id = $1 AND user_id = $2 AND deleted_at IS NULL
       RETURNING id`,
      [input.organizationId, input.userId, role, roleId],
    );
    if (!membership.rows[0]) throw new PanelError('Conta não encontrada nesta empresa.');
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    if (error instanceof PanelError) throw error;
    if (isUniqueViolation(error)) throw new PanelError('Já existe uma conta com este e-mail.');
    throw error;
  } finally {
    client.release();
  }
}

export async function deleteAccount(organizationId: string, userId: string): Promise<void> {
  if (!isUuid(organizationId) || !isUuid(userId)) throw new PanelError('Conta inválida.');
  const client = await database().connect();
  try {
    await client.query('BEGIN');
    await assertKeepsOwner(client, organizationId, userId, 'MEMBER');
    await client.query(
      `UPDATE organization_memberships
       SET active = false, deleted_at = now(), updated_at = now(), version = version + 1
       WHERE organization_id = $1 AND user_id = $2 AND deleted_at IS NULL`,
      [organizationId, userId],
    );
    await client.query(
      `UPDATE users
       SET active = false, deleted_at = now(), updated_at = now(), version = version + 1
       WHERE id = $1 AND deleted_at IS NULL
         AND NOT EXISTS (
           SELECT 1 FROM organization_memberships m
           WHERE m.user_id = users.id AND m.deleted_at IS NULL
         )`,
      [userId],
    );
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export const functionOptions = STORE_FUNCTIONS;
