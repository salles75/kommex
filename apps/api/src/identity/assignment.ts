import { HttpStatus } from '@nestjs/common';

import { domainProblem } from '../common/http';

export function assertAssignableFunction(
  role: { isProtected: boolean; active: boolean } | null | undefined,
): asserts role is { isProtected: boolean; active: boolean } {
  if (!role) {
    throw domainProblem('ROLE_NOT_FOUND', 'Function not found', HttpStatus.NOT_FOUND);
  }
  if (role.isProtected) {
    throw domainProblem(
      'ROLE_PROTECTED',
      'The owner function cannot be assigned',
      HttpStatus.FORBIDDEN,
    );
  }
  if (!role.active) {
    throw domainProblem(
      'ROLE_INACTIVE',
      'Inactive functions cannot be assigned',
      HttpStatus.CONFLICT,
    );
  }
}
