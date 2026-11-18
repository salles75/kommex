import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Injectable,
  Logger,
  Module,
  OnModuleInit,
  Param,
  Patch,
} from '@nestjs/common';
import {
  UpdateBranchRequest,
  UpdateOrganizationRequest,
  updateBranchRequestSchema,
  updateOrganizationRequestSchema,
  uuidSchema,
} from '@kommex/contracts';
import { hash } from 'argon2';
import { and, eq } from 'drizzle-orm';
import { DomainError, ZodValidationPipe, domainProblem } from '../common/http';
import { environment } from '../config/environment';
import { DatabaseService } from '../database/database.service';
import {
  auditEvents,
  branches,
  organizationMemberships,
  organizations,
  users,
  warehouses,
} from '../database/schema';
import { ensureProtectedOwnerRole } from '../identity/owner-role';
import { assertPermission, type AuthenticatedUser, permissionsFor } from '../identity/identity.module';
import { CurrentTenant } from './current-tenant';

export { CurrentTenant };

@Injectable()
export class BootstrapService implements OnModuleInit {
  private readonly logger = new Logger(BootstrapService.name);

  constructor(private readonly database: DatabaseService) {}

  async onModuleInit(): Promise<void> {
    const config = environment();
    const organizationValues = [
      config.APP_BOOTSTRAP_ORGANIZATION_NAME,
      config.APP_BOOTSTRAP_ORGANIZATION_SLUG,
      config.APP_BOOTSTRAP_BRANCH_NAME,
    ];
    if (organizationValues.every((value) => !value)) return;
    if (organizationValues.some((value) => !value)) {
      throw new Error('Organization bootstrap variables must be set together');
    }
    const adminValues = [
      config.APP_BOOTSTRAP_ADMIN_NAME,
      config.APP_BOOTSTRAP_ADMIN_EMAIL,
      config.APP_BOOTSTRAP_ADMIN_PASSWORD,
    ];
    const withAdmin = adminValues.every((value) => Boolean(value));
    if (adminValues.some((value) => Boolean(value)) && !withAdmin) {
      throw new Error('Admin bootstrap variables must be set together');
    }

    const organizationName = config.APP_BOOTSTRAP_ORGANIZATION_NAME!;
    const organizationSlug = config.APP_BOOTSTRAP_ORGANIZATION_SLUG!.toLowerCase();
    const branchName = config.APP_BOOTSTRAP_BRANCH_NAME!;

    await this.database.db.transaction(async (tx) => {
      const existingOrganization = await tx.query.organizations.findFirst({
        where: eq(organizations.slug, organizationSlug),
      });
      const organization =
        existingOrganization ??
        (
          await tx
            .insert(organizations)
            .values({
              name: organizationName,
              slug: organizationSlug,
            })
            .returning()
        )[0]!;

      if (withAdmin) {
        const adminName = config.APP_BOOTSTRAP_ADMIN_NAME!;
        const adminEmail = config.APP_BOOTSTRAP_ADMIN_EMAIL!.toLowerCase();
        const existingUser = await tx.query.users.findFirst({
          where: eq(users.email, adminEmail),
        });
        const user =
          existingUser ??
          (
            await tx
              .insert(users)
              .values({
                name: adminName,
                email: adminEmail,
                passwordHash: await hash(config.APP_BOOTSTRAP_ADMIN_PASSWORD!),
              })
              .returning()
          )[0]!;

        await tx
          .insert(organizationMemberships)
          .values({
            organizationId: organization.id,
            userId: user.id,
            role: 'OWNER',
          })
          .onConflictDoNothing({
            target: [organizationMemberships.organizationId, organizationMemberships.userId],
          });

        const ownerRoleId = await ensureProtectedOwnerRole(tx, organization.id);
        await tx
          .update(organizationMemberships)
          .set({ roleId: ownerRoleId, updatedAt: new Date() })
          .where(
            and(
              eq(organizationMemberships.organizationId, organization.id),
              eq(organizationMemberships.userId, user.id),
              eq(organizationMemberships.role, 'OWNER'),
            ),
          );
      }

      const existingBranch = await tx.query.branches.findFirst({
        where: and(eq(branches.organizationId, organization.id), eq(branches.name, branchName)),
      });
      const branch =
        existingBranch ??
        (
          await tx
            .insert(branches)
            .values({
              organizationId: organization.id,
              name: branchName,
            })
            .returning()
        )[0]!;

      await tx
        .insert(warehouses)
        .values({
          organizationId: organization.id,
          branchId: branch.id,
          name: `${branchName} Warehouse`,
        })
        .onConflictDoNothing({
          target: [warehouses.organizationId, warehouses.name],
        });
    });
    this.logger.log(`Bootstrap ensured for organization ${organizationSlug}`);
  }
}

@Controller()
export class OrganizationController {
  constructor(private readonly database: DatabaseService) {}

  @Get('organization')
  async profile(@CurrentTenant() principal: AuthenticatedUser) {
    const organization = await this.database.db.query.organizations.findFirst({
      where: eq(organizations.id, principal.organizationId),
    });
    const branchRows = await this.database.db
      .select()
      .from(branches)
      .where(eq(branches.organizationId, principal.organizationId));
    return { organization, branches: branchRows };
  }

  @Patch('organization')
  async updateOrganization(
    @CurrentTenant() principal: AuthenticatedUser,
    @Body(new ZodValidationPipe(updateOrganizationRequestSchema)) input: UpdateOrganizationRequest,
  ) {
    assertPermission(principal, 'organization.write');
    const [updated] = await this.database.db
      .update(organizations)
      .set({ ...input, updatedAt: new Date() })
      .where(eq(organizations.id, principal.organizationId))
      .returning();
    await this.database.db.insert(auditEvents).values({
      organizationId: principal.organizationId,
      actorUserId: principal.userId,
      action: 'organization.updated',
      entityType: 'organization',
      entityId: principal.organizationId,
      payload: { changedFields: Object.keys(input).sort() },
    });
    return updated;
  }

  @Patch('branches/:id')
  async updateBranch(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) branchId: string,
    @Body(new ZodValidationPipe(updateBranchRequestSchema)) input: UpdateBranchRequest,
  ) {
    assertPermission(principal, 'organization.write');
    if (input.nfceSeries !== undefined || input.nfeSeries !== undefined) {
      const current = await this.database.db.query.branches.findFirst({
        columns: { nfceSeries: true, nfeSeries: true },
        where: and(eq(branches.organizationId, principal.organizationId), eq(branches.id, branchId)),
      });
      if (!current) throw new DomainError('Branch not found', HttpStatus.NOT_FOUND);
      const nfceSeries = input.nfceSeries ?? current.nfceSeries;
      const nfeSeries = input.nfeSeries ?? current.nfeSeries;
      if (nfceSeries === nfeSeries) {
        throw domainProblem(
          'FISCAL_SERIES',
          'A série da NFC-e e a da NF-e precisam ser diferentes. A numeração de cada modelo fica na sua própria série.',
          HttpStatus.UNPROCESSABLE_ENTITY,
        );
      }
    }
    const { nfceMaxAmount, nfceContingencyMaxAmount, ...branchInput } = input;
    const [updated] = await this.database.db
      .update(branches)
      .set({
        ...branchInput,
        ...(nfceMaxAmount !== undefined ? { nfceMaxAmount: nfceMaxAmount.toFixed(2) } : {}),
        ...(nfceContingencyMaxAmount !== undefined
          ? { nfceContingencyMaxAmount: nfceContingencyMaxAmount.toFixed(2) }
          : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(branches.organizationId, principal.organizationId), eq(branches.id, branchId)))
      .returning();
    if (!updated) throw new DomainError('Branch not found', HttpStatus.NOT_FOUND);
    return updated;
  }
}

@Controller()
export class MeController {
  constructor(private readonly database: DatabaseService) {}

  @Get('me')
  async me(@CurrentTenant() principal: AuthenticatedUser) {
    const [user] = await this.database.db
      .select({ name: users.name, email: users.email })
      .from(users)
      .where(eq(users.id, principal.userId))
      .limit(1);
    return {
      ...principal,
      name: user?.name,
      email: user?.email ?? principal.email,
      permissions: principal.permissions ?? permissionsFor(principal.role),
    };
  }
}

@Module({
  controllers: [MeController, OrganizationController],
  providers: [BootstrapService],
})
export class TenantsModule {}
