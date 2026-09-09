import { Controller, Get, Query } from '@nestjs/common';
import { ListAuditEventsQuery, listAuditEventsQuerySchema } from '@kommex/contracts';

import { ZodValidationPipe } from '../common/http';
import { assertPermission } from '../identity/permissions';
import { AuthenticatedUser } from '../identity/identity.module';
import { CurrentTenant } from '../tenants/tenants.module';
import { AuditService } from './audit.service';

@Controller('audit')
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get('events')
  list(
    @CurrentTenant() principal: AuthenticatedUser,
    @Query(new ZodValidationPipe(listAuditEventsQuerySchema)) query: ListAuditEventsQuery,
  ) {
    assertPermission(principal, 'audit.read');
    return this.audit.list(principal.organizationId, query);
  }
}
