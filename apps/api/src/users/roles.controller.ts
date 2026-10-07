import {
  Body,
  Controller,
  Delete,
  Get,
  HttpStatus,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import {
  CreateOrganizationRoleRequest,
  UpdateOrganizationRoleRequest,
  createOrganizationRoleRequestSchema,
  permissionSchema,
  updateOrganizationRoleRequestSchema,
  uuidSchema,
  type Permission,
} from '@kommex/contracts';
import { and, asc, desc, eq, sql } from 'drizzle-orm';

import { AuditService } from '../audit/audit.module';
import { ZodValidationPipe, domainProblem } from '../common/http';
import { DatabaseService } from '../database/database.service';
import { auditEvents, organizationMemberships, organizationRoles } from '../database/schema';
import { assertPermission, permissionsFor, type AuthenticatedUser } from '../identity/identity.module';
import { CurrentTenant } from '../tenants/tenants.module';

function storedPermissions(values: readonly string[], locked: boolean): Permission[] {
  if (locked) return permissionsFor('OWNER');
  return values.filter((item): item is Permission => permissionSchema.safeParse(item).success);
}

@Controller('organization-roles')
export class OrganizationRolesController {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  async list(@CurrentTenant() principal: AuthenticatedUser) {
    assertPermission(principal, 'users.manage');
    const rows = await this.database.db
      .select({
        id: organizationRoles.id,
        name: organizationRoles.name,
        permissions: organizationRoles.permissions,
        isProtected: organizationRoles.isProtected,
        active: organizationRoles.active,
        memberCount: sql<number>`count(${organizationMemberships.id})::int`,
      })
      .from(organizationRoles)
      .leftJoin(organizationMemberships, eq(organizationMemberships.roleId, organizationRoles.id))
      .where(eq(organizationRoles.organizationId, principal.organizationId))
      .groupBy(organizationRoles.id)
      .orderBy(desc(organizationRoles.isProtected), asc(organizationRoles.name));
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      permissions: storedPermissions(row.permissions, row.isProtected),
      protected: row.isProtected,
      active: row.active,
      memberCount: Number(row.memberCount),
    }));
  }

  @Post()
  async create(
    @CurrentTenant() principal: AuthenticatedUser,
    @Body(new ZodValidationPipe(createOrganizationRoleRequestSchema))
    input: CreateOrganizationRoleRequest,
  ) {
    assertPermission(principal, 'users.manage');
    const permissions = [...new Set(input.permissions)];
    return this.database.db.transaction(async (tx) => {
      await this.assertNameAvailable(tx, principal.organizationId, input.name);
      const [created] = await tx
        .insert(organizationRoles)
        .values({
          organizationId: principal.organizationId,
          name: input.name,
          permissions,
        })
        .returning();
      await tx.insert(auditEvents).values(
        this.audit.event({
          organizationId: principal.organizationId,
          actorUserId: principal.userId,
          action: 'organization_role.created',
          entityType: 'organization_role',
          entityId: created!.id,
          payload: { name: created!.name },
        }),
      );
      return {
        id: created!.id,
        name: created!.name,
        permissions: storedPermissions(created!.permissions, false),
        protected: false,
        active: created!.active,
        memberCount: 0,
      };
    });
  }

  @Patch(':id')
  async update(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) roleId: string,
    @Body(new ZodValidationPipe(updateOrganizationRoleRequestSchema))
    input: UpdateOrganizationRoleRequest,
  ) {
    assertPermission(principal, 'users.manage');
    const current = await this.findInOrganization(principal.organizationId, roleId);
    if (current.isProtected && (input.permissions !== undefined || input.active === false)) {
      throw domainProblem(
        'ROLE_PROTECTED',
        'The owner function cannot lose access',
        HttpStatus.FORBIDDEN,
      );
    }
    if (input.active === false) {
      const members = await this.memberCount(roleId);
      if (members > 0) {
        throw domainProblem(
          'ROLE_IN_USE',
          'Move the people out of this function before deactivating it',
          HttpStatus.CONFLICT,
        );
      }
    }
    return this.database.db.transaction(async (tx) => {
      if (input.name) await this.assertNameAvailable(tx, principal.organizationId, input.name, roleId);
      const [updated] = await tx
        .update(organizationRoles)
        .set({
          name: input.name ?? current.name,
          permissions: current.isProtected
            ? permissionsFor('OWNER')
            : input.permissions === undefined
              ? current.permissions
              : [...new Set(input.permissions)],
          active: input.active ?? current.active,
          updatedAt: new Date(),
        })
        .where(eq(organizationRoles.id, current.id))
        .returning();
      await tx.insert(auditEvents).values(
        this.audit.event({
          organizationId: principal.organizationId,
          actorUserId: principal.userId,
          action: 'organization_role.updated',
          entityType: 'organization_role',
          entityId: current.id,
          payload: { name: updated!.name },
        }),
      );
      return {
        id: updated!.id,
        name: updated!.name,
        permissions: storedPermissions(updated!.permissions, updated!.isProtected),
        protected: updated!.isProtected,
        active: updated!.active,
        memberCount: await this.memberCount(updated!.id),
      };
    });
  }

  @Delete(':id')
  async remove(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) roleId: string,
  ) {
    assertPermission(principal, 'users.manage');
    const current = await this.findInOrganization(principal.organizationId, roleId);
    if (current.isProtected) {
      throw domainProblem(
        'ROLE_PROTECTED',
        'The owner function cannot be removed',
        HttpStatus.FORBIDDEN,
      );
    }
    const members = await this.memberCount(roleId);
    if (members > 0) {
      throw domainProblem(
        'ROLE_IN_USE',
        'Move the people out of this function before removing it',
        HttpStatus.CONFLICT,
      );
    }
    await this.database.db.transaction(async (tx) => {
      await tx.insert(auditEvents).values(
        this.audit.event({
          organizationId: principal.organizationId,
          actorUserId: principal.userId,
          action: 'organization_role.deleted',
          entityType: 'organization_role',
          entityId: current.id,
          payload: { name: current.name },
        }),
      );
      await tx.delete(organizationRoles).where(eq(organizationRoles.id, current.id));
    });
    return { id: current.id };
  }

  private async findInOrganization(organizationId: string, roleId: string) {
    const role = await this.database.db.query.organizationRoles.findFirst({
      where: and(eq(organizationRoles.organizationId, organizationId), eq(organizationRoles.id, roleId)),
    });
    if (!role) throw domainProblem('ROLE_NOT_FOUND', 'Function not found', HttpStatus.NOT_FOUND);
    return role;
  }

  private async memberCount(roleId: string): Promise<number> {
    const [row] = await this.database.db
      .select({ value: sql<number>`count(*)::int` })
      .from(organizationMemberships)
      .where(eq(organizationMemberships.roleId, roleId));
    return Number(row?.value ?? 0);
  }

  private async assertNameAvailable(
    tx: Pick<DatabaseService['db'], 'select'>,
    organizationId: string,
    name: string,
    exceptId?: string,
  ): Promise<void> {
    const rows = await tx
      .select({ id: organizationRoles.id })
      .from(organizationRoles)
      .where(
        and(
          eq(organizationRoles.organizationId, organizationId),
          sql`lower(${organizationRoles.name}) = lower(${name})`,
        ),
      );
    if (rows.some((row) => row.id !== exceptId)) {
      throw domainProblem('ROLE_NAME_TAKEN', 'A function with this name already exists', HttpStatus.CONFLICT);
    }
  }
}
