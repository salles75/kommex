import {
  Body,
  CanActivate,
  Controller,
  ExecutionContext,
  Injectable,
  Module,
  Post,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { APP_GUARD, Reflector } from '@nestjs/core';
import { createSecretKey } from 'node:crypto';
import { verify } from 'argon2';
import { and, eq } from 'drizzle-orm';
import { SignJWT, jwtVerify } from 'jose';
import {
  AuthResponse,
  LoginRequest,
  loginRequestSchema,
  roleSchema,
  uuidSchema,
  type Role,
} from '@kommex/contracts';
import { z } from 'zod';
import { environment } from '../config/environment';
import { ZodValidationPipe } from '../common/http';
import { DatabaseService } from '../database/database.service';
import { organizationMemberships, organizationRoles, organizations, users } from '../database/schema';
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
        role: organizationMemberships.role,
        permissions: organizationRoles.permissions,
        isProtected: organizationRoles.isProtected,
      })
      .from(organizationMemberships)
      .leftJoin(organizationRoles, eq(organizationRoles.id, organizationMemberships.roleId))
      .where(
        and(
          eq(organizationMemberships.id, principal.membershipId),
          eq(organizationMemberships.organizationId, principal.organizationId),
        ),
      )
      .limit(1);
    if (!row?.active) throw new UnauthorizedException('Invalid or expired access token');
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

@Injectable()
export class AuthService {
  constructor(
    private readonly database: DatabaseService,
    private readonly tokens: TokenService,
  ) {}

  async login(input: LoginRequest): Promise<AuthResponse> {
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
          eq(organizations.slug, input.organizationSlug.toLowerCase()),
          eq(users.active, true),
          eq(organizations.active, true),
          eq(organizationMemberships.active, true),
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
}

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Post('login')
  login(
    @Body(new ZodValidationPipe(loginRequestSchema)) input: LoginRequest,
  ): Promise<AuthResponse> {
    return this.auth.login(input);
  }
}

@Module({
  controllers: [AuthController],
  providers: [AuthService, TokenService, { provide: APP_GUARD, useClass: JwtAuthGuard }],
  exports: [TokenService],
})
export class IdentityModule {}
