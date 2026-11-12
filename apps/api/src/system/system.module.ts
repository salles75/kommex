import { Controller, Get, HttpCode, Module, Post } from '@nestjs/common';

import type { InstallationUpdate } from '@kommex/contracts';
import type { AuthenticatedUser } from '../identity/identity.module';
import { CurrentTenant } from '../tenants/tenants.module';
import { SystemUpdateService } from './system-update.service';

@Controller('system')
export class SystemController {
  constructor(private readonly updates: SystemUpdateService) {}

  @Get('update')
  status(@CurrentTenant() _principal: AuthenticatedUser): Promise<InstallationUpdate> {
    return this.updates.status();
  }

  @Post('update')
  @HttpCode(202)
  apply(@CurrentTenant() _principal: AuthenticatedUser): Promise<InstallationUpdate> {
    return this.updates.apply();
  }
}

@Module({
  controllers: [SystemController],
  providers: [SystemUpdateService],
})
export class SystemModule {}
