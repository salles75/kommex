import {
  Body,
  CanActivate,
  ConflictException,
  Controller,
  ExecutionContext,
  Get,
  Injectable,
  Patch,
  Module,
  NotFoundException,
  Post,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { APP_GUARD, Reflector } from '@nestjs/core';
import { createSecretKey } from 'node:crypto';
import { hash, verify } from 'argon2';
import { and, eq, isNull, or, sql } from 'drizzle-orm';
import { SignJWT, jwtVerify } from 'jose';
import {
  AuthResponse,
  CompanyAccess,
  FirstAccessRequest,
  LoginRequest,
  UpdateOwnProfileRequest,
  firstAccessRequestSchema,
  loginRequestSchema,
  updateOwnProfileRequestSchema,
  roleSchema,
  uuidSchema,
  type Role,
} from '@kommex/contracts';
import { z } from 'zod';
import { environment } from '../config/environment';
import { assertLoginAllowed, recordLoginFailure, recordLoginSuccess } from './login-throttle';
import { SyncModule, SyncService } from '../sync/sync.module';
import { ZodValidationPipe } from '../common/http';
import { DatabaseService } from '../database/database.service';
import { CurrentTenant } from '../tenants/current-tenant';
import { organizationMemberships, organizationRoles, organizations, users } from '../database/schema';
import { ensureProtectedOwnerRole } from './owner-role';
import { assertPermission, permissionsFromAssignment, type Permission } from './permissions';

export { assertPermission, can, permissionsFor } from './permissions';
export type { Permission } from './permissions';

export interface AuthenticatedUser {
  userId: string;
  membershipId: string;
  organizationId: string;
  organizationSlug: string;
  role: Role;
  email: string;
  permissions?: Permission[];
}

/**
 * Field-level commercial policy: MEMBER may create and edit ordinary data,
 * while named permissions are required for status, fiscal, financial, and stock fields.
 */
export function assertPrivilegedFieldChanges(
  principal: AuthenticatedUser,
  input: Record<string, unknown>,
  protectedFields: readonly string[],
  permission: Permission,
): void {
  if (protectedFields.some((field) => Object.prototype.hasOwnProperty.call(input, field))) {
    assertPermission(principal, permission);
  }
}

export const PUBLIC_ROUTE = 'public-route';
export const Public = () => SetMetadata(PUBLIC_ROUTE, true);

const jwtClaimsSchema = z.object({
  sub: uuidSchema,
  membership: uuidSchema,
  org: uuidSchema,
  orgSlug: z.string().min(1),
  role: roleSchema,
  email: z.string().email(),
});

@Injectable()
export class TokenService {
  private readonly config = environment();
  private readonly key = createSecretKey(Buffer.from(this.config.APP_JWT_SECRET, 'utf8'));

  async issue(user: AuthenticatedUser): Promise<string> {
    return new SignJWT({
      membership: user.membershipId,
      org: user.organizationId,
      orgSlug: user.organizationSlug,
      role: user.role,
      email: user.email,
    })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setSubject(user.userId)
      .setIssuer(this.config.APP_JWT_ISSUER)
      .setIssuedAt()
      .setExpirationTime(`${this.config.APP_JWT_EXPIRATION_SECONDS}s`)
      .sign(this.key);
  }

  async verify(token: string): Promise<AuthenticatedUser> {
    try {
      const { payload } = await jwtVerify(token, this.key, {
        issuer: this.config.APP_JWT_ISSUER,
        algorithms: ['HS256'],
      });
      const claims = jwtClaimsSchema.parse(payload);
      return {
        userId: claims.sub,
        membershipId: claims.membership,
        organizationId: claims.org,
        organizationSlug: claims.orgSlug,
        role: claims.role,
        email: claims.email,
      };
    } catch {
      throw new UnauthorizedException('Invalid or expired access token');
    }
  }
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: TokenService,
    private readonly database: DatabaseService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (
      this.reflector.getAllAndOverride<boolean>(PUBLIC_ROUTE, [
        context.getHandler(),
        context.getClass(),
      ])
    ) {
      return true;
    }

    const request = context.switchToHttp().getRequest<{
      headers: { authorization?: string };
      user?: AuthenticatedUser;
    }>();
    const [scheme, token] = request.headers.authorization?.split(' ') ?? [];
    if (scheme !== 'Bearer' || !token) {
      throw new UnauthorizedException('Bearer token required');
    }
    request.user = await this.attachAccess(await this.tokens.verify(token));
    return true;
  }

  private async attachAccess(principal: AuthenticatedUser): Promise<AuthenticatedUser> {
    const [row] = await this.database.db
      .select({
        active: organizationMemberships.active,
        organizationActive: organizations.active,
        role: organizationMemberships.role,
        permissions: organizationRoles.permissions,
        isProtected: organizationRoles.isProtected,
      })
      .from(organizationMemberships)
      .innerJoin(organizations, eq(organizations.id, organizationMemberships.organizationId))
      .leftJoin(organizationRoles, eq(organizationRoles.id, organizationMemberships.roleId))
      .where(
        and(
          eq(organizationMemberships.id, principal.membershipId),
          eq(organizationMemberships.organizationId, principal.organizationId),
        ),
      )
      .limit(1);
    if (!row?.active || !row.organizationActive) throw new UnauthorizedException('Invalid or expired access token');
    let role: Role;
    try {
      role = roleSchema.parse(row.role);
    } catch {
      throw new UnauthorizedException('Invalid or expired access token');
    }
    return {
      ...principal,
      role,
      permissions: permissionsFromAssignment({
        role: row.role,
        protected: row.isProtected,
        permissions: row.permissions,
      }),
    };
  }
}

function companySlug(value: string): string {
  const normalized = value.normalize('NFD').replace(/\p{M}/gu, '');
  const slug = normalized
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/g, '');
  return slug || 'empresa';
}

function databaseIsLocal(): boolean {
  try {
    const host = new URL(environment().DATABASE_URL).hostname.replace(/^\[|\]$/g, '').toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '::1';
  } catch {
    return false;
  }
}

@Injectable()
export class AuthService {
  constructor(
    private readonly database: DatabaseService,
    private readonly tokens: TokenService,
    private readonly sync: SyncService,
  ) {}

  async login(input: LoginRequest): Promise<AuthResponse> {
    assertLoginAllowed(input.email);
    try {
      const local = await this.loginLocal(input);
      recordLoginSuccess(input.email);
      await this.sync.remember(input);
      return local;
    } catch (error) {
      if (!(error instanceof UnauthorizedException)) throw error;
    }
    if (!databaseIsLocal()) {
      recordLoginFailure(input.email);
      assertLoginAllowed(input.email);
      throw new UnauthorizedException('Invalid credentials');
    }
    const adopted = (await this.sync.adopt(input)) || (await this.sync.adoptCloud(input));
    if (!adopted) {
      recordLoginFailure(input.email);
      assertLoginAllowed(input.email);
      throw new UnauthorizedException('Invalid credentials');
    }
    recordLoginSuccess(input.email);
    return this.loginLocal(input);
  }

  private async loginLocal(input: LoginRequest): Promise<AuthResponse> {
    const rows = await this.database.db
      .select({
        userId: users.id,
        membershipId: organizationMemberships.id,
        name: users.name,
        email: users.email,
        passwordHash: users.passwordHash,
        organizationId: organizations.id,
        organizationSlug: organizations.slug,
        role: organizationMemberships.role,
      })
      .from(users)
      .innerJoin(organizationMemberships, eq(organizationMemberships.userId, users.id))
      .innerJoin(organizations, eq(organizations.id, organizationMemberships.organizationId))
      .where(
        and(
          eq(users.email, input.email.toLowerCase()),
          or(
            eq(organizations.slug, companySlug(input.organizationSlug)),
            sql`lower(${organizations.name}) = ${input.organizationSlug.trim().toLowerCase()}`,
          ),
          eq(users.active, true),
          isNull(users.deletedAt),
          eq(organizations.active, true),
          eq(organizationMemberships.active, true),
          isNull(organizationMemberships.deletedAt),
        ),
      )
      .limit(1);

    const match = rows[0];
    if (!match || !(await verify(match.passwordHash, input.password))) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const principal: AuthenticatedUser = {
      userId: match.userId,
      membershipId: match.membershipId,
      organizationId: match.organizationId,
      organizationSlug: match.organizationSlug,
      role: roleSchema.parse(match.role),
      email: match.email,
    };
    return {
      accessToken: await this.tokens.issue(principal),
      tokenType: 'Bearer',
      expiresInSeconds: environment().APP_JWT_EXPIRATION_SECONDS,
      user: {
        id: match.userId,
        name: match.name,
        email: match.email,
        organizationId: match.organizationId,
        organizationSlug: match.organizationSlug,
        role: roleSchema.parse(match.role),
      },
    };
  }

  async company(): Promise<CompanyAccess> {
    const rows = await this.database.db
      .select({
        id: organizations.id,
        name: organizations.name,
        slug: organizations.slug,
      })
      .from(organizations)
      .where(eq(organizations.active, true))
      .limit(2);
    const organization = rows[0];
    if (!organization || rows.length !== 1) {
      throw new NotFoundException('A empresa ainda não está pronta neste computador.');
    }
    const [membership] = await this.database.db
      .select({ id: organizationMemberships.id })
      .from(organizationMemberships)
      .where(eq(organizationMemberships.organizationId, organization.id))
      .limit(1);
    return {
      name: organization.name,
      slug: organization.slug,
      needsAdmin: !membership,
    };
  }

  async updateProfile(
    principal: AuthenticatedUser,
    input: UpdateOwnProfileRequest,
  ): Promise<{ id: string; name: string; email: string }> {
    const [user] = await this.database.db
      .select({ id: users.id, email: users.email, passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.id, principal.userId))
      .limit(1);
    if (!user || !(await verify(user.passwordHash, input.currentPassword))) {
      throw new UnauthorizedException('A senha atual não confere.');
    }
    const email = input.email.toLowerCase();
    if (email !== user.email) {
      const [taken] = await this.database.db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, email))
        .limit(1);
      if (taken) throw new ConflictException('Já existe um acesso com este e-mail.');
    }
    const name = input.name.trim();
    await this.database.db
      .update(users)
      .set({
        name,
        email,
        ...(input.password ? { passwordHash: await hash(input.password) } : {}),
        updatedAt: new Date(),
      })
      .where(eq(users.id, user.id));
    return { id: user.id, name, email };
  }

  async firstAccess(input: FirstAccessRequest): Promise<AuthResponse> {
    if (await this.sync.companyExistsOnLan(input.organizationSlug)) {
      throw new ConflictException('A empresa já está na rede. Entre com o seu e-mail.');
    }
    const organization = await this.findCompany(input.organizationSlug);
    return this.database.db.transaction(async (tx) => {
      const [membership] = await tx
        .select({ id: organizationMemberships.id })
        .from(organizationMemberships)
        .where(eq(organizationMemberships.organizationId, organization.id))
        .limit(1);
      if (membership) {
        throw new ConflictException('A empresa já tem administrador. Entre com o seu e-mail.');
      }
      const [user] = await tx
        .insert(users)
        .values({
          name: input.name.trim(),
          email: input.email.toLowerCase(),
          passwordHash: await hash(input.password),
        })
        .returning();
      const [created] = await tx
        .insert(organizationMemberships)
        .values({
          organizationId: organization.id,
          userId: user!.id,
          role: 'OWNER',
        })
        .returning();
      const ownerRoleId = await ensureProtectedOwnerRole(tx, organization.id);
      await tx
        .update(organizationMemberships)
        .set({ roleId: ownerRoleId, updatedAt: new Date() })
        .where(eq(organizationMemberships.id, created!.id));
      const principal: AuthenticatedUser = {
        userId: user!.id,
        membershipId: created!.id,
        organizationId: organization.id,
        organizationSlug: organization.slug,
        role: 'OWNER',
        email: user!.email,
      };
      return {
        accessToken: await this.tokens.issue(principal),
        tokenType: 'Bearer',
        expiresInSeconds: environment().APP_JWT_EXPIRATION_SECONDS,
        user: {
          id: user!.id,
          name: user!.name,
          email: user!.email,
          organizationId: organization.id,
          organizationSlug: organization.slug,
          role: 'OWNER',
        },
      };
    });
  }

  private async findCompany(typed: string): Promise<{ id: string; name: string; slug: string }> {
    const rows = await this.database.db
      .select({
        id: organizations.id,
        name: organizations.name,
        slug: organizations.slug,
      })
      .from(organizations)
      .where(
        and(
          eq(organizations.active, true),
          or(
            eq(organizations.slug, companySlug(typed)),
            sql`lower(${organizations.name}) = ${typed.trim().toLowerCase()}`,
          ),
        ),
      )
      .limit(2);
    const organization = rows[0];
    if (!organization || rows.length !== 1) {
      throw new NotFoundException('Não encontrei essa empresa. Use o mesmo nome informado na instalação.');
    }
    return organization;
  }
}

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Get('company')
  company(): Promise<CompanyAccess> {
    return this.auth.company();
  }

  @Public()
  @Post('login')
  login(
    @Body(new ZodValidationPipe(loginRequestSchema)) input: LoginRequest,
  ): Promise<AuthResponse> {
    return this.auth.login(input);
  }

  @Patch('profile')
  updateProfile(
    @CurrentTenant() principal: AuthenticatedUser,
    @Body(new ZodValidationPipe(updateOwnProfileRequestSchema)) input: UpdateOwnProfileRequest,
  ): Promise<{ id: string; name: string; email: string }> {
    return this.auth.updateProfile(principal, input);
  }

  @Public()
  @Post('first-access')
  firstAccess(
    @Body(new ZodValidationPipe(firstAccessRequestSchema)) input: FirstAccessRequest,
  ): Promise<AuthResponse> {
    return this.auth.firstAccess(input);
  }
}

@Module({
  imports: [SyncModule],
  controllers: [AuthController],
  providers: [AuthService, TokenService, { provide: APP_GUARD, useClass: JwtAuthGuard }],
  exports: [TokenService],
})
export class IdentityModule {}
