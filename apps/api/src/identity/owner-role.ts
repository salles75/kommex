import { and, eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import * as schema from '../database/schema';
import { organizationRoles } from '../database/schema';
import { PERMISSIONS } from './permissions';

type Executor = Pick<NodePgDatabase<typeof schema>, 'insert' | 'query' | 'update'>;

export async function ensureProtectedOwnerRole(
  tx: Executor,
  organizationId: string,
): Promise<string> {
  const existing = await tx.query.organizationRoles.findFirst({
    where: and(
      eq(organizationRoles.organizationId, organizationId),
      eq(organizationRoles.isProtected, true),
    ),
  });
  if (existing) {
    await tx
      .update(organizationRoles)
      .set({ permissions: [...PERMISSIONS], active: true, updatedAt: new Date() })
      .where(eq(organizationRoles.id, existing.id));
    return existing.id;
  }
  const [created] = await tx
    .insert(organizationRoles)
    .values({
      organizationId,
      name: 'Proprietário',
      permissions: [...PERMISSIONS],
      isProtected: true,
      active: true,
    })
    .returning();
  return created!.id;
}
