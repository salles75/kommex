import { HttpStatus, Injectable } from '@nestjs/common';

import { domainProblem } from '../common/http';
import { environment } from '../config/environment';
import { DatabaseService } from '../database/database.service';
import { auditEvents } from '../database/schema';
import { AuditService } from '../audit/audit.service';
import type { AuthenticatedUser } from '../identity/identity.module';
import { assertPermission } from '../identity/permissions';
import { BACKUP_SCOPES, omitReplicaSecrets, quoteIdentifier, selectList, tablesFor } from './backup.catalog';

interface ColumnInfo {
  column_name: string;
  data_type: string;
}

export interface BackupFile {
  name: string;
  body: string;
}

export interface CompanySnapshot {
  product: 'kommex';
  kind: 'backup';
  version: 1;
  exportedAt: string;
  organizationId: string;
  scopes: string[];
  tables: Record<string, unknown[]>;
}

@Injectable()
export class BackupService {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  describe(principal: AuthenticatedUser): {
    scopes: Array<{ id: string; label: string }>;
    lan: { name: string; port: number } | null;
  } {
    assertPermission(principal, 'organization.write');
    const env = environment();
    return {
      scopes: BACKUP_SCOPES.map((scope) => ({ id: scope.id, label: scope.label })),
      lan: env.KOMMEX_LAN_NAME && env.KOMMEX_LAN_PORT
        ? { name: env.KOMMEX_LAN_NAME, port: env.KOMMEX_LAN_PORT }
        : null,
    };
  }

  snapshot(principal: AuthenticatedUser): Promise<CompanySnapshot> {
    assertPermission(principal, 'organization.write');
    return this.collect(
      principal.organizationId,
      BACKUP_SCOPES.map((scope) => scope.id),
      true,
    );
  }

  async export(principal: AuthenticatedUser, body: unknown): Promise<BackupFile> {
    assertPermission(principal, 'organization.write');
    const scopeIds = readScopes(body);
    const payload = await this.collect(principal.organizationId, scopeIds, false);

    await this.database.db.insert(auditEvents).values(
      this.audit.event({
        organizationId: principal.organizationId,
        actorUserId: principal.userId,
        action: 'backup.exported',
        entityType: 'backup',
        payload: {
          scopes: scopeIds,
          tables: Object.fromEntries(
            Object.entries(payload.tables).map(([table, rows]) => [table, rows.length]),
          ),
        },
      }),
    );

    const stamp = payload.exportedAt.replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
    const slug = principal.organizationSlug.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 40);
    return {
      name: `kommex-backup-${slug || 'empresa'}-${stamp}.json`,
      body: JSON.stringify(payload),
    };
  }

  private async collect(
    organizationId: string,
    scopeIds: string[],
    omitSecrets: boolean,
  ): Promise<CompanySnapshot> {
    const tables = tablesFor(scopeIds);
    const payload: CompanySnapshot = {
      product: 'kommex',
      kind: 'backup',
      version: 1,
      exportedAt: new Date().toISOString(),
      organizationId,
      scopes: scopeIds,
      tables: {},
    };
    for (const table of tables) {
      payload.tables[table] = await this.rows(table, organizationId, omitSecrets);
    }
    return payload;
  }

  private async rows(table: string, organizationId: string, omitSecrets: boolean): Promise<unknown[]> {
    const columns = await this.database.pool.query<ColumnInfo>(
      `SELECT column_name, data_type
       FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = $1
       ORDER BY ordinal_position`,
      [table],
    );
    if (!columns.rowCount) {
      throw domainProblem(
        'BACKUP_TABLE',
        'Não foi possível ler uma parte dos dados da empresa.',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
    const names = new Set(columns.rows.map((column) => column.column_name));
    const order = names.has('id') ? quoteIdentifier('id') : '1';
    const where =
      table === 'organizations'
        ? `${quoteIdentifier('id')} = $1`
        : table === 'users'
          ? `${quoteIdentifier('id')} IN (SELECT ${quoteIdentifier('user_id')} FROM ${quoteIdentifier('organization_memberships')} WHERE ${quoteIdentifier('organization_id')} = $1)`
          : `${quoteIdentifier('organization_id')} = $1`;
    const result = await this.database.pool.query<{ data: unknown }>(
      `SELECT row_to_json(row) AS data
       FROM (
         SELECT ${selectList(columns.rows)}
         FROM ${quoteIdentifier(table)}
         WHERE ${where}
         ORDER BY ${order}
       ) AS row`,
      [organizationId],
    );
    return result.rows.map((row) => {
      const data = row.data;
      if (!omitSecrets || !data || typeof data !== 'object' || Array.isArray(data)) return data;
      return omitReplicaSecrets(table, data as Record<string, unknown>);
    });
  }
}

function readScopes(body: unknown): string[] {
  const scopes = body && typeof body === 'object' ? (body as { scopes?: unknown }).scopes : undefined;
  if (!Array.isArray(scopes) || scopes.some((item) => typeof item !== 'string')) {
    throw domainProblem('BACKUP_SCOPE', 'Escolha o que entra no backup.', HttpStatus.BAD_REQUEST);
  }
  const unique = [...new Set(scopes)];
  if (!unique.length) {
    throw domainProblem('BACKUP_SCOPE', 'Escolha o que entra no backup.', HttpStatus.BAD_REQUEST);
  }
  try {
    tablesFor(unique);
  } catch {
    throw domainProblem('BACKUP_SCOPE', 'Escolha o que entra no backup.', HttpStatus.BAD_REQUEST);
  }
  return unique;
}
