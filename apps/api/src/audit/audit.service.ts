import { Injectable } from '@nestjs/common';
import { ListAuditEventsQuery } from '@kommex/contracts';
import { and, desc, eq, sql } from 'drizzle-orm';

import { DatabaseService } from '../database/database.service';
import { auditEvents, users } from '../database/schema';

export interface AuditEventInput {
  organizationId: string;
  actorUserId: string;
  action: string;
  entityType: string;
  entityId?: string;
  payload?: Record<string, unknown>;
}

@Injectable()
export class AuditService {
  constructor(private readonly database: DatabaseService) {}

  event(input: AuditEventInput): AuditEventInput & { payload: Record<string, unknown> } {
    return { ...input, payload: input.payload ?? {} };
  }

  async list(organizationId: string, query: ListAuditEventsQuery) {
    const limit = query.limit ?? 50;
    const offset = query.offset ?? 0;
    const filters = [eq(auditEvents.organizationId, organizationId)];
    if (query.entityType) {
      filters.push(eq(auditEvents.entityType, query.entityType));
    }
    if (query.entityId) {
      filters.push(eq(auditEvents.entityId, query.entityId));
    }
    const where = and(...filters);

    const [countRow, rows] = await Promise.all([
      this.database.db
        .select({ value: sql<number>`count(*)::int` })
        .from(auditEvents)
        .where(where),
      this.database.db
        .select({
          id: auditEvents.id,
          actorUserId: auditEvents.actorUserId,
          actorEmail: users.email,
          action: auditEvents.action,
          entityType: auditEvents.entityType,
          entityId: auditEvents.entityId,
          payload: auditEvents.payload,
          createdAt: auditEvents.createdAt,
        })
        .from(auditEvents)
        .leftJoin(users, eq(users.id, auditEvents.actorUserId))
        .where(where)
        .orderBy(desc(auditEvents.createdAt))
        .limit(limit)
        .offset(offset),
    ]);

    return {
      items: rows.map((row) => ({
        ...row,
        payload: (row.payload ?? {}) as Record<string, unknown>,
        createdAt: row.createdAt.toISOString(),
      })),
      total: countRow[0]?.value ?? 0,
      limit,
      offset,
    };
  }
}
