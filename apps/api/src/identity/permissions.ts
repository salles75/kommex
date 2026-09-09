import { permissionSchema, type Permission, type Role } from '@kommex/contracts';
import { HttpStatus } from '@nestjs/common';

import { domainProblem } from '../common/http';

export type { Permission };

export const PERMISSIONS = permissionSchema.options;

const ALL = new Set<Permission>(PERMISSIONS);

const ROLE_PERMISSIONS: Record<Role, ReadonlySet<Permission>> = {
  OWNER: ALL,
  ADMIN: ALL,
  MEMBER: new Set<Permission>(),
};

export function permissionsFor(role: Role): Permission[] {
  return [...ROLE_PERMISSIONS[role]];
}

export function can(principal: { role: Role }, permission: Permission): boolean {
  return ROLE_PERMISSIONS[principal.role].has(permission);
}

export function assertPermission(principal: { role: Role }, permission: Permission): void {
  if (!can(principal, permission)) {
    throw domainProblem('FORBIDDEN', `Missing permission: ${permission}`, HttpStatus.FORBIDDEN);
  }
}
