import {
  Controller,
  Get,
  HttpStatus,
  Injectable,
  Module,
  Post,
  Req,
  SetMetadata,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { Observable, from, catchError } from 'rxjs';

import { BackupModule } from '../backup/backup.module';
import { domainProblem } from '../common/http';
import { environment } from '../config/environment';
import { StoreGate } from '../database/store-gate';
import type { AuthenticatedUser } from '../identity/identity.module';
import { CurrentTenant } from '../tenants/current-tenant';
import { CloudSyncService } from './cloud/cloud-sync.service';
import type { OutboxRow } from './cloud/cloud-sync';
import { LanDirectory } from './lan-directory';
import { SyncService } from './sync.service';

const Public = () => SetMetadata('public-route', true);

type RelayRequest = {
  rawBody?: string;
  body?: {
    rows?: OutboxRow[];
    organizationId?: string;
    table?: string;
    since?: string;
  };
  headers: Record<string, string | string[] | undefined>;
};

export { SyncService } from './sync.service';

const LOCAL_PREFIXES = ['auth', 'sync', 'backup', 'actuator'];

@Injectable()
export class ReplicaWriteInterceptor implements NestInterceptor {
  constructor(
    private readonly sync: SyncService,
    private readonly gate: StoreGate,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<{
      method?: string;
      url?: string;
      body?: unknown;
      headers?: Record<string, string | string[] | undefined>;
    }>();
    const method = request.method ?? 'GET';
    const url = request.url ?? '';
    const path = url.split('?')[0]?.replace(/^\/api\/v1\/?/, '') ?? '';
    const writing = method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS';
    const local =
      LOCAL_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`)) ||
      path === 'organization/base-computer' ||
      path === 'organization/this-computer';
    if (writing && !local && (this.gate.maintenance || this.gate.consult)) {
      throw domainProblem(
        this.gate.maintenance ? 'STORE_MAINTENANCE' : 'STORE_CONSULT',
        this.gate.maintenance ? 'Sistema em manutenção.' : 'Esta instalação está somente para consulta.',
        this.gate.maintenance ? HttpStatus.SERVICE_UNAVAILABLE : HttpStatus.CONFLICT,
      );
    }
    if (environment().KOMMEX_PRINCIPAL === false) return next.handle();
    if (!this.sync.hasPeer()) return next.handle();
    if (!writing || local) return next.handle();
    const contentType = request.headers?.['content-type'];
    const header = Array.isArray(contentType) ? contentType[0] : contentType;
    if (header && !header.includes('application/json') && !header.includes('+json')) return next.handle();
    return from(this.sync.forward({ method, url, body: request.body })).pipe(
      catchError((error: unknown) => {
        const offline =
          typeof error === 'object' &&
          error !== null &&
          'getStatus' in error &&
          typeof error.getStatus === 'function' &&
          (error as { getStatus: () => number }).getStatus() === HttpStatus.SERVICE_UNAVAILABLE;
        if (offline) return next.handle();
        throw error;
      }),
    );
  }
}

@Controller('sync')
export class SyncController {
  constructor(
    private readonly sync: SyncService,
    private readonly cloud: CloudSyncService,
  ) {}

  @Get('snapshot')
  snapshot(@CurrentTenant() principal: AuthenticatedUser) {
    return this.sync.snapshot(principal);
  }

  @Get('status')
  status() {
    return this.cloud.status();
  }

  @Public()
  @Post('inbox')
  inbox(@Req() request: RelayRequest) {
    const raw = request.rawBody ?? '';
    this.cloud.assertRelay(relayHeader(request.headers, 'x-kommex-stamp'), relayHeader(request.headers, 'x-kommex-sign'), raw);
    const rows = Array.isArray(request.body?.rows) ? request.body.rows : [];
    return this.cloud.acceptClientBatch(rows);
  }

  @Public()
  @Post('feed')
  feed(@Req() request: RelayRequest) {
    const raw = request.rawBody ?? '';
    this.cloud.assertRelay(relayHeader(request.headers, 'x-kommex-stamp'), relayHeader(request.headers, 'x-kommex-sign'), raw);
    return this.cloud.feed(
      typeof request.body?.organizationId === 'string' ? request.body.organizationId : '',
      typeof request.body?.table === 'string' ? request.body.table : '',
      typeof request.body?.since === 'string' ? request.body.since : '',
    ).then((rows) => ({ rows }));
  }
}

function relayHeader(headers: RelayRequest['headers'], name: string): string {
  const value = headers[name];
  return Array.isArray(value) ? (value[0] ?? '') : (value ?? '');
}

@Module({
  imports: [BackupModule],
  controllers: [SyncController],
  providers: [LanDirectory, SyncService, CloudSyncService, { provide: APP_INTERCEPTOR, useClass: ReplicaWriteInterceptor }],
  exports: [SyncService, LanDirectory],
})
export class SyncModule {}
