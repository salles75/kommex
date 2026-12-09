import { permissionSchema, type Permission, type Role } from '@kommex/contracts';

const ALL = permissionSchema.options;

const CASHIER: Permission[] = [
  'sales.cancel',
  'cash.session',
  'cash.movement',
  'fiscal.issue',
  'fiscal.cancel',
  'returns.close',
  'reports.read',
];

const SELLER: Permission[] = ['sales.cancel', 'fiscal.issue', 'reports.read'];

export const STORE_FUNCTIONS: Array<{ role: Exclude<Role, 'OWNER'>; name: string; permissions: Permission[] }> = [
  { role: 'ADMIN', name: 'Administrador', permissions: [...ALL] },
  { role: 'MEMBER', name: 'Equipe', permissions: [] },
  { role: 'CASHIER', name: 'Caixa', permissions: CASHIER },
  { role: 'SELLER', name: 'Vendedor', permissions: SELLER },
];

export function functionByRole(role: string) {
  return STORE_FUNCTIONS.find((item) => item.role === role) ?? null;
}

export function companySlug(value: string): string {
  const normalized = value.normalize('NFD').replace(/\p{M}/gu, '');
  const slug = normalized
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/g, '');
  return slug || 'empresa';
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID.test(value);
}
