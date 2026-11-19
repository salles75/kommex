import { Body, Controller, Get, HttpStatus, Module, Param, Patch, Post } from '@nestjs/common';
import {
  CreateUserRequest,
  UpdateUserRequest,
  createUserRequestSchema,
  updateUserRequestSchema,
  uuidSchema,
} from '@kommex/contracts';
import { hash } from 'argon2';
import { and, eq } from 'drizzle-orm';

import { AuditModule, AuditService } from '../audit/audit.module';
import { DomainError, ZodValidationPipe, domainProblem } from '../common/http';
import { DatabaseService } from '../database/database.service';
import { auditEvents, organizationMemberships, organizationRoles, users } from '../database/schema';
import { assertAssignableFunction } from '../identity/assignment';
import { assertPermission, type AuthenticatedUser } from '../identity/identity.module';
import { CurrentTenant } from '../tenants/tenants.module';
import { OrganizationRolesController } from './roles.controller';

@Controller('users')
export class UsersController {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  async list(@CurrentTenant() principal: AuthenticatedUser) {
    assertPermission(principal, 'users.manage');
    return this.database.db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        active: organizationMemberships.active,
        role: organizationMemberships.role,
        roleId: organizationMemberships.roleId,
        roleName: organizationRoles.name,
        protected: organizationRoles.isProtected,
        commissionPercent: organizationMemberships.commissionPercent,
        membershipId: organizationMemberships.id,
      })
      .from(organizationMemberships)
      .innerJoin(users, eq(users.id, organizationMemberships.userId))
      .leftJoin(organizationRoles, eq(organizationRoles.id, organizationMemberships.roleId))
      .where(eq(organizationMemberships.organizationId, principal.organizationId));
  }

  @Post()
  async create(
    @CurrentTenant() principal: AuthenticatedUser,
    @Body(new ZodValidationPipe(createUserRequestSchema)) input: CreateUserRequest,
  ) {
    assertPermission(principal, 'users.manage');
    const assigned = await this.database.db.query.organizationRoles.findFirst({
      where: and(
        eq(organizationRoles.id, input.roleId),
        eq(organizationRoles.organizationId, principal.organizationId),
      ),
    });
    assertAssignableFunction(assigned);
    const email = input.email.toLowerCase();
    return this.database.db.transaction(async (tx) => {
      const existing = await tx.query.users.findFirst({ where: eq(users.email, email) });
      if (existing) {
        throw domainProblem('USER_EXISTS', 'Já existe um acesso com este e-mail.', HttpStatus.CONFLICT);
      }
      const [user] = await tx
        .insert(users)
        .values({
          name: input.name,
          email,
          passwordHash: await hash(input.password),
        })
        .returning();
      const [membership] = await tx
        .insert(organizationMemberships)
        .values({
          organizationId: principal.organizationId,
          userId: user!.id,
          role: 'MEMBER',
          roleId: assigned.id,
          commissionPercent:
            input.commissionPercent == null ? null : input.commissionPercent.toFixed(2),
        })
        .returning();
      await tx.insert(auditEvents).values(
        this.audit.event({
          organizationId: principal.organizationId,
          actorUserId: principal.userId,
          action: 'user.created',
          entityType: 'user',
          entityId: user!.id,
          payload: { roleId: assigned.id, roleName: assigned.name },
        }),
      );
      return {
        id: user!.id,
        name: user!.name,
        email: user!.email,
        role: membership!.role,
        roleId: membership!.roleId,
        roleName: assigned.name,
        protected: false,
        commissionPercent: membership!.commissionPercent,
      };
    });
  }

  @Patch(':id')
  async update(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) userId: string,
    @Body(new ZodValidationPipe(updateUserRequestSchema)) input: UpdateUserRequest,
  ) {
    assertPermission(principal, 'users.manage');
    const membership = await this.database.db.query.organizationMemberships.findFirst({
      where: and(
        eq(organizationMemberships.organizationId, principal.organizationId),
        eq(organizationMemberships.userId, userId),
      ),
    });
    if (!membership) throw new DomainError('User not found', HttpStatus.NOT_FOUND);
    const currentRole = membership.roleId
      ? await this.database.db.query.organizationRoles.findFirst({
          where: and(
            eq(organizationRoles.id, membership.roleId),
            eq(organizationRoles.organizationId, principal.organizationId),
          ),
        })
      : null;
    const locked = membership.role === 'OWNER' || currentRole?.isProtected === true;
    if (locked && input.active === false) {
      throw domainProblem('ROLE_PROTECTED', 'The owner cannot be deactivated', HttpStatus.FORBIDDEN);
    }
    if (locked && input.roleId && input.roleId !== membership.roleId) {
      throw domainProblem('ROLE_PROTECTED', 'The owner function cannot be changed', HttpStatus.FORBIDDEN);
    }
    let nextRoleId = membership.roleId;
    let nextRole = membership.role;
    if (input.roleId && input.roleId !== membership.roleId) {
      const assigned = await this.database.db.query.organizationRoles.findFirst({
        where: and(
          eq(organizationRoles.id, input.roleId),
          eq(organizationRoles.organizationId, principal.organizationId),
        ),
      });
      assertAssignableFunction(assigned);
      nextRoleId = assigned.id;
      nextRole = 'MEMBER';
    }
    const profile: { name?: string; email?: string; passwordHash?: string; updatedAt?: Date } = {};
    if (input.name !== undefined) profile.name = input.name;
    if (input.email !== undefined) {
      const current = await this.database.db.query.users.findFirst({
        columns: { email: true },
        where: eq(users.id, userId),
      });
      if (!current) throw new DomainError('User not found', HttpStatus.NOT_FOUND);
      if (input.email !== current.email) {
        const taken = await this.database.db.query.users.findFirst({
          columns: { id: true },
          where: eq(users.email, input.email),
        });
        if (taken) {
          throw domainProblem('USER_EXISTS', 'Já existe um acesso com este e-mail.', HttpStatus.CONFLICT);
        }
        profile.email = input.email;
      }
    }
    if (input.password) profile.passwordHash = await hash(input.password);
    if (profile.name !== undefined || profile.email !== undefined || profile.passwordHash !== undefined) {
      profile.updatedAt = new Date();
      await this.database.db.update(users).set(profile).where(eq(users.id, userId));
    }
    if (profile.name !== undefined || profile.email !== undefined) {
      await this.database.db.insert(auditEvents).values(
        this.audit.event({
          organizationId: principal.organizationId,
          actorUserId: principal.userId,
          action: 'user.updated',
          entityType: 'user',
          entityId: userId,
          payload: {
            ...(profile.name !== undefined ? { name: profile.name } : {}),
            ...(profile.email !== undefined ? { email: profile.email } : {}),
          },
        }),
      );
    }
    if (profile.passwordHash !== undefined) {
      await this.database.db.insert(auditEvents).values(
        this.audit.event({
          organizationId: principal.organizationId,
          actorUserId: principal.userId,
          action: 'user.password_reset',
          entityType: 'user',
          entityId: userId,
        }),
      );
    }
    const [updated] = await this.database.db
      .update(organizationMemberships)
      .set({
        role: nextRole,
        roleId: nextRoleId,
        active: input.active ?? membership.active,
        commissionPercent:
          input.commissionPercent === undefined
            ? membership.commissionPercent
            : input.commissionPercent === null
              ? null
              : input.commissionPercent.toFixed(2),
        updatedAt: new Date(),
      })
      .where(eq(organizationMemberships.id, membership.id))
      .returning();
    return updated;
  }
}

@Module({
  imports: [AuditModule],
  controllers: [UsersController, OrganizationRolesController],
})
export class UsersModule {}
