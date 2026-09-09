import { HttpStatus } from '@nestjs/common';

import { DomainError } from '../common/http';
import { assertPermission, can, permissionsFor } from './permissions';

describe('named permissions', () => {
  it('gives owner and admin every named permission', () => {
    expect(can({ role: 'OWNER' }, 'inventory.adjust')).toBe(true);
    expect(can({ role: 'ADMIN' }, 'audit.read')).toBe(true);
    expect(permissionsFor('ADMIN')).toContain('pricing.discount.override');
  });

  it('denies member privileged operations', () => {
    expect(can({ role: 'MEMBER' }, 'inventory.adjust')).toBe(false);
    expect(can({ role: 'MEMBER' }, 'audit.read')).toBe(false);
    expect(permissionsFor('MEMBER')).toEqual([]);
  });

  it('throws FORBIDDEN when the principal lacks the permission', () => {
    try {
      assertPermission({ role: 'MEMBER' }, 'inventory.adjust');
      throw new Error('expected DomainError');
    } catch (error) {
      expect(error).toBeInstanceOf(DomainError);
      expect(error).toMatchObject({
        status: HttpStatus.FORBIDDEN,
        errorCode: 'FORBIDDEN',
      });
    }
  });
});
