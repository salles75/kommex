import { permissionSchema, roleSchema, type Permission, type Role } from '@kommex/contracts';
import { HttpStatus } from '@nestjs/common';

import { domainProblem } from '../common/http';

export type { Permission };

export const PERMISSIONS = permissionSchema.options;

const ALL = new Set<Permission>(PERMISSIONS);

const CASHIER = new Set<Permission>([
  'sales.cancel',
  'cash.session',
  'cash.movement',
  'fiscal.issue',
  'fiscal.cancel',
  'returns.close',
  'reports.read',
]);

const SELLER = new Set<Permission>(['sales.cancel', 'fiscal.issue', 'reports.read']);

const ROLE_PERMISSIONS: Record<Role, ReadonlySet<Permission>> = {
  OWNER: ALL,
  ADMIN: ALL,
  MEMBER: new Set<Permission>(),
  CASHIER,
  SELLER,
};

export function permissionsFor(role: Role): Permission[] {
  return [...ROLE_PERMISSIONS[role]];
}

export function permissionsFromAssignment(input: {
  role: string;
  protected?: boolean | null;
  permissions?: readonly string[] | null;
}): Permission[] {
  if (input.role === 'OWNER' || input.protected) return permissionsFor('OWNER');
  if (input.permissions) {
    return input.permissions.filter(
      (item): item is Permission => permissionSchema.safeParse(item).success,
    );
  }
  const parsed = roleSchema.safeParse(input.role);
  return parsed.success ? permissionsFor(parsed.data) : [];
}

export function can(
  principal: { role: Role; permissions?: readonly Permission[] },
  permission: Permission,
): boolean {
  if (principal.permissions) return principal.permissions.includes(permission);
  return ROLE_PERMISSIONS[principal.role].has(permission);
}

export function assertPermission(
  principal: { role: Role; permissions?: readonly Permission[] },
  permission: Permission,
): void {
  if (!can(principal, permission)) {
    throw domainProblem('FORBIDDEN', `Missing permission: ${permission}`, HttpStatus.FORBIDDEN);
  }
}
