import {
  Controller,
  createParamDecorator,
  ExecutionContext,
  Get,
  Injectable,
  Logger,
  Module,
  OnModuleInit,
} from '@nestjs/common';
import { hash } from 'argon2';
import { and, eq } from 'drizzle-orm';
import { environment } from '../config/environment';
import { DatabaseService } from '../database/database.service';
import {
  branches,
  organizationMemberships,
  organizations,
  users,
  warehouses,
} from '../database/schema';
import { AuthenticatedUser, permissionsFor } from '../identity/identity.module';

export const CurrentTenant = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthenticatedUser => {
    return context.switchToHttp().getRequest<{ user: AuthenticatedUser }>().user;
  },
);

@Injectable()
export class BootstrapService implements OnModuleInit {
  private readonly logger = new Logger(BootstrapService.name);

  constructor(private readonly database: DatabaseService) {}

  async onModuleInit(): Promise<void> {
    const config = environment();
    const values = [
      config.APP_BOOTSTRAP_ORGANIZATION_NAME,
      config.APP_BOOTSTRAP_ORGANIZATION_SLUG,
      config.APP_BOOTSTRAP_BRANCH_NAME,
      config.APP_BOOTSTRAP_ADMIN_NAME,
      config.APP_BOOTSTRAP_ADMIN_EMAIL,
      config.APP_BOOTSTRAP_ADMIN_PASSWORD,
    ];
    if (values.every((value) => !value)) return;
    if (values.some((value) => !value)) {
      throw new Error('All APP_BOOTSTRAP_* variables must be set together');
    }

    const organizationName = config.APP_BOOTSTRAP_ORGANIZATION_NAME!;
    const organizationSlug = config.APP_BOOTSTRAP_ORGANIZATION_SLUG!.toLowerCase();
    const branchName = config.APP_BOOTSTRAP_BRANCH_NAME!;
    const adminName = config.APP_BOOTSTRAP_ADMIN_NAME!;
    const adminEmail = config.APP_BOOTSTRAP_ADMIN_EMAIL!.toLowerCase();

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
export class MeController {
  @Get('me')
  me(@CurrentTenant() principal: AuthenticatedUser) {
    return { ...principal, permissions: permissionsFor(principal.role) };
  }
}

@Module({
  controllers: [MeController],
  providers: [BootstrapService],
})
export class TenantsModule {}
