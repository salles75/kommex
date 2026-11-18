import { Body, Controller, Get, Module, Post, Res } from '@nestjs/common';

import { AuditService } from '../audit/audit.service';
import type { AuthenticatedUser } from '../identity/identity.module';
import { CurrentTenant } from '../tenants/current-tenant';
import { BackupService } from './backup.service';

@Controller('backup')
export class BackupController {
  constructor(private readonly backups: BackupService) {}

  @Get()
  describe(@CurrentTenant() principal: AuthenticatedUser) {
    return this.backups.describe(principal);
  }

  @Post()
  async create(
    @CurrentTenant() principal: AuthenticatedUser,
    @Body() body: unknown,
    @Res() reply: {
      header(name: string, value: string): { type(value: string): { send(body: string): Promise<void> } };
    },
  ): Promise<void> {
    const file = await this.backups.export(principal, body);
    await reply
      .header('Content-Disposition', `attachment; filename="${file.name}"`)
      .type('application/json; charset=utf-8')
      .send(file.body);
  }
}

@Module({
  controllers: [BackupController],
  providers: [BackupService, AuditService],
  exports: [BackupService],
})
export class BackupModule {}
