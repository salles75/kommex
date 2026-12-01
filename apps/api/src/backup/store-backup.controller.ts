import { Body, Controller, Get, Param, Post, Put, Res } from '@nestjs/common';

import type { AuthenticatedUser } from '../identity/identity.module';
import { CurrentTenant } from '../tenants/current-tenant';
import { StoreBackupService } from './store-backup.service';

@Controller('backup/store')
export class StoreBackupController {
  constructor(private readonly store: StoreBackupService) {}

  @Get()
  describe(@CurrentTenant() principal: AuthenticatedUser) {
    return this.store.describe(principal);
  }

  @Put()
  save(@CurrentTenant() principal: AuthenticatedUser, @Body() body: unknown) {
    return this.store.save(principal, body);
  }

  @Post('run')
  run(@CurrentTenant() principal: AuthenticatedUser) {
    return this.store.runNow(principal);
  }

  @Post('close')
  close(@CurrentTenant() principal: AuthenticatedUser, @Body() body: unknown) {
    return this.store.close(principal, body);
  }

  @Post('inspect')
  inspect(@CurrentTenant() principal: AuthenticatedUser, @Body() body: unknown) {
    return this.store.inspect(principal, body);
  }

  @Post('restore')
  restore(@CurrentTenant() principal: AuthenticatedUser, @Body() body: unknown) {
    return this.store.restore(principal, body);
  }

  @Get('runs/:id/file')
  async download(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id') id: string,
    @Res() reply: {
      header(name: string, value: string): { type(value: string): { send(body: unknown): Promise<void> } };
    },
  ): Promise<void> {
    const file = await this.store.file(principal, id);
    await reply.header('Content-Disposition', `attachment; filename="${file.name}"`).type('application/octet-stream').send(file.stream);
  }
}
