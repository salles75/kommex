import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Injectable,
  Logger,
  Module,
  OnModuleInit,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import {
  PixQrRequest,
  UpdateBranchRequest,
  SetBaseComputerRequest,
  UpdateOrganizationRequest,
  pixQrRequestSchema,
  setBaseComputerRequestSchema,
  updateBranchRequestSchema,
  updateOrganizationRequestSchema,
  uuidSchema,
} from '@kommex/contracts';
import { toBuffer } from 'qrcode';
import { hash } from 'argon2';
import { and, eq } from 'drizzle-orm';
import { DomainError, ZodValidationPipe, domainProblem } from '../common/http';
import {
  buildPixBrCode,
  maskPixKey,
  normalizePixKey,
  parsePixAmount,
  pixReceiverName,
} from '../payments/pix-brcode';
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
import { thisMachine } from './base-computer';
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

function organizationForRole<T extends object>(organization: T | undefined, role: string): T | undefined {
  if (!organization || role === 'OWNER') return organization;
  const copy = { ...organization };
  delete (copy as { baseComputerId?: unknown }).baseComputerId;
  delete (copy as { baseComputerName?: unknown }).baseComputerName;
  delete (copy as { baseComputerAt?: unknown }).baseComputerAt;
  return copy;
}

function normalizeOrganizationPix(input: UpdateOrganizationRequest): UpdateOrganizationRequest {
  if (!input.pixKey) return input;
  if (!input.pixKeyType) {
    throw domainProblem('PIX_KEY_INVALID', 'Informe o tipo da chave PIX.', HttpStatus.UNPROCESSABLE_ENTITY);
  }
  return { ...input, pixKey: normalizePixKey(input.pixKeyType, input.pixKey) };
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
    return { organization: organizationForRole(organization, principal.role), branches: branchRows };
  }

  @Patch('organization')
  async updateOrganization(
    @CurrentTenant() principal: AuthenticatedUser,
    @Body(new ZodValidationPipe(updateOrganizationRequestSchema)) input: UpdateOrganizationRequest,
  ) {
    assertPermission(principal, 'organization.write');
    const patch = normalizeOrganizationPix(input);
    const [updated] = await this.database.db
      .update(organizations)
      .set({ ...patch, updatedAt: new Date() })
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
    return organizationForRole(updated, principal.role);
  }

  @Get('organization/this-computer')
  async thisComputer(@CurrentTenant() principal: AuthenticatedUser) {
    if (principal.role !== 'OWNER') {
      throw domainProblem(
        'FORBIDDEN',
        'Só o proprietário consulta o computador principal.',
        HttpStatus.FORBIDDEN,
      );
    }
    return thisMachine();
  }

  @Post('organization/base-computer')
  async setBaseComputer(
    @CurrentTenant() principal: AuthenticatedUser,
    @Body(new ZodValidationPipe(setBaseComputerRequestSchema)) input: SetBaseComputerRequest,
  ) {
    if (principal.role !== 'OWNER') {
      throw domainProblem(
        'FORBIDDEN',
        'Só o proprietário define o computador principal.',
        HttpStatus.FORBIDDEN,
      );
    }
    const cleared = input.clear === true;
    const machine = cleared ? null : await thisMachine();
    const [updated] = await this.database.db
      .update(organizations)
      .set(
        cleared
          ? { baseComputerId: null, baseComputerName: null, baseComputerAt: null }
          : {
              baseComputerId: machine?.machineId ?? null,
              baseComputerName: input.name ?? null,
              baseComputerAt: new Date(),
            },
      )
      .where(eq(organizations.id, principal.organizationId))
      .returning({
        baseComputerId: organizations.baseComputerId,
        baseComputerName: organizations.baseComputerName,
        baseComputerAt: organizations.baseComputerAt,
      });
    if (!updated) {
      throw domainProblem('ORGANIZATION_NOT_FOUND', 'Empresa não encontrada.', HttpStatus.NOT_FOUND);
    }
    await this.database.db.insert(auditEvents).values({
      organizationId: principal.organizationId,
      actorUserId: principal.userId,
      action: cleared ? 'organization.base_computer_cleared' : 'organization.base_computer_set',
      entityType: 'organization',
      entityId: principal.organizationId,
      payload: cleared ? {} : { name: updated.baseComputerName },
    });
    return updated;
  }

  @Post('organization/pix-qr')
  @HttpCode(HttpStatus.OK)
  async pixQr(
    @CurrentTenant() principal: AuthenticatedUser,
    @Body(new ZodValidationPipe(pixQrRequestSchema)) input: PixQrRequest,
  ) {
    const organization = await this.database.db.query.organizations.findFirst({
      where: eq(organizations.id, principal.organizationId),
    });
    if (!organization?.pixKey || !organization.pixKeyType) {
      throw domainProblem(
        'PIX_NOT_CONFIGURED',
        'Cadastre a chave PIX em Empresa para gerar o QR.',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
    const key = normalizePixKey(organization.pixKeyType, organization.pixKey);
    const amount = parsePixAmount(input.amount);
    const payload = buildPixBrCode({
      key,
      merchantName: organization.name,
      merchantCity: organization.city,
      amount,
    });
    const png = await toBuffer(payload, { errorCorrectionLevel: 'M', margin: 1, width: 280, type: 'png' });
    return {
      payload,
      pngBase64: png.toString('base64'),
      amount: amount.toFixed(2),
      receiver: pixReceiverName(organization.name),
      keyHint: maskPixKey(key),
    };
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
    const [organization] = await this.database.db
      .select({ id: organizations.id, name: organizations.name, slug: organizations.slug })
      .from(organizations)
      .where(eq(organizations.id, principal.organizationId))
      .limit(1);
    return {
      ...principal,
      name: user?.name ?? '',
      email: user?.email ?? principal.email,
      permissions: principal.permissions ?? permissionsFor(principal.role),
      organization: organization ?? {
        id: principal.organizationId,
        name: principal.organizationSlug,
        slug: principal.organizationSlug,
      },
    };
  }
}

@Module({
  controllers: [MeController, OrganizationController],
  providers: [BootstrapService],
})
export class TenantsModule {}
