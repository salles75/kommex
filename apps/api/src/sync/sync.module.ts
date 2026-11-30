import {
  Controller,
  Get,
  Injectable,
  Module,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { Observable, from } from 'rxjs';

import { BackupModule } from '../backup/backup.module';
import type { AuthenticatedUser } from '../identity/identity.module';
import { CurrentTenant } from '../tenants/current-tenant';
import { LanDirectory } from './lan-directory';
import { SyncService } from './sync.service';

export { SyncService } from './sync.service';

const LOCAL_PREFIXES = ['auth', 'sync', 'backup', 'actuator'];

@Injectable()
export class ReplicaWriteInterceptor implements NestInterceptor {
  constructor(private readonly sync: SyncService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (!this.sync.hasPeer()) return next.handle();
    const request = context.switchToHttp().getRequest<{
      method?: string;
      url?: string;
      body?: unknown;
      headers?: Record<string, string | string[] | undefined>;
    }>();
    const method = request.method ?? 'GET';
    if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return next.handle();
    const url = request.url ?? '';
    const path = url.split('?')[0]?.replace(/^\/api\/v1\/?/, '') ?? '';
    if (
      LOCAL_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`)) ||
      path === 'organization/base-computer' ||
      path === 'organization/this-computer'
    ) {
      return next.handle();
    }
    const contentType = request.headers?.['content-type'];
    const header = Array.isArray(contentType) ? contentType[0] : contentType;
    if (header && !header.includes('application/json') && !header.includes('+json')) return next.handle();
    return from(this.sync.forward({ method, url, body: request.body }));
  }
}

@Controller('sync')
export class SyncController {
  constructor(private readonly sync: SyncService) {}

  @Get('snapshot')
  snapshot(@CurrentTenant() principal: AuthenticatedUser) {
    return this.sync.snapshot(principal);
  }
}

@Module({
  imports: [BackupModule],
  controllers: [SyncController],
  providers: [LanDirectory, SyncService, { provide: APP_INTERCEPTOR, useClass: ReplicaWriteInterceptor }],
  exports: [SyncService, LanDirectory],
})
export class SyncModule {}
