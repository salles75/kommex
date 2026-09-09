import { z } from 'zod';

import { uuidSchema } from './common';

export const listAuditEventsQuerySchema = z
  .object({
    entityType: z.string().trim().min(1).max(100).optional(),
    entityId: uuidSchema.optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
    offset: z.coerce.number().int().min(0).optional(),
  })
  .strip();
export type ListAuditEventsQuery = z.infer<typeof listAuditEventsQuerySchema>;

export const auditEventSchema = z.object({
  id: uuidSchema,
  actorUserId: uuidSchema.nullable(),
  actorEmail: z.string().email().nullable(),
  action: z.string(),
  entityType: z.string(),
  entityId: uuidSchema.nullable(),
  payload: z.record(z.unknown()),
  createdAt: z.string().datetime(),
});
export type AuditEvent = z.infer<typeof auditEventSchema>;

export const auditEventListSchema = z.object({
  items: z.array(auditEventSchema),
  total: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
  offset: z.number().int().nonnegative(),
});
export type AuditEventList = z.infer<typeof auditEventListSchema>;
