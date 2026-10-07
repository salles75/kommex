import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import {
  CreateSupplierRequest,
  createSupplierRequestSchema,
  UpdateSupplierRequest,
  updateSupplierRequestSchema,
  uuidSchema,
} from '@kommex/contracts';
import { and, desc, eq } from 'drizzle-orm';
import { AuditModule, AuditService } from '../audit/audit.module';
import { DomainError, ZodValidationPipe } from '../common/http';
import { DatabaseService } from '../database/database.service';
import { auditEvents, suppliers } from '../database/schema';
import { assertPrivilegedFieldChanges, AuthenticatedUser } from '../identity/identity.module';
import { CurrentTenant } from '../tenants/tenants.module';

const protectedSupplierFields = [
  'code',
  'document',
  'stateRegistration',
  'municipalRegistration',
  'taxPayerType',
  'status',
] as const;

type SupplierRow = typeof suppliers.$inferSelect;

function serializeSupplier(row: SupplierRow) {
  const { organizationId: _organizationId, ...supplier } = row;
  return {
    ...supplier,
    createdAt: supplier.createdAt.toISOString(),
    updatedAt: supplier.updatedAt.toISOString(),
  };
}

@Injectable()
export class SuppliersService {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  async list(organizationId: string) {
    const rows = await this.database.db
      .select()
      .from(suppliers)
      .where(eq(suppliers.organizationId, organizationId))
      .orderBy(desc(suppliers.createdAt));
    return rows.map(serializeSupplier);
  }

  async detail(organizationId: string, supplierId: string) {
    const supplier = (
      await this.database.db
        .select()
        .from(suppliers)
        .where(and(eq(suppliers.organizationId, organizationId), eq(suppliers.id, supplierId)))
        .limit(1)
    )[0];
    if (!supplier) {
      throw new NotFoundException('Supplier not found');
    }
    return serializeSupplier(supplier);
  }

  async create(principal: AuthenticatedUser, input: CreateSupplierRequest) {
    assertPrivilegedFieldChanges(
      principal,
      input,
      protectedSupplierFields,
      'suppliers.privileged_fields',
    );
    return this.database.db.transaction(async (tx) => {
      if (input.document) {
        const duplicate = await tx.query.suppliers.findFirst({
          columns: { id: true },
          where: and(
            eq(suppliers.organizationId, principal.organizationId),
            eq(suppliers.document, input.document),
          ),
        });
        if (duplicate) {
          throw new DomainError('CPF/CNPJ is already registered', HttpStatus.CONFLICT);
        }
      }
      const supplier = (
        await tx
          .insert(suppliers)
          .values({
            organizationId: principal.organizationId,
            ...input,
          })
          .returning()
      )[0]!;
      await tx.insert(auditEvents).values(
        this.audit.event({
          organizationId: principal.organizationId,
          actorUserId: principal.userId,
          action: 'supplier.created',
          entityType: 'supplier',
          entityId: supplier.id,
        }),
      );
      return serializeSupplier(supplier);
    });
  }

  async update(principal: AuthenticatedUser, supplierId: string, input: UpdateSupplierRequest) {
    assertPrivilegedFieldChanges(
      principal,
      input,
      protectedSupplierFields,
      'suppliers.privileged_fields',
    );
    return this.database.db.transaction(async (tx) => {
      if (input.document) {
        const duplicate = await tx.query.suppliers.findFirst({
          columns: { id: true },
          where: and(
            eq(suppliers.organizationId, principal.organizationId),
            eq(suppliers.document, input.document),
          ),
        });
        if (duplicate && duplicate.id !== supplierId) {
          throw new DomainError('CPF/CNPJ is already registered', HttpStatus.CONFLICT);
        }
      }
      const supplier = (
        await tx
          .update(suppliers)
          .set({
            ...input,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(suppliers.organizationId, principal.organizationId),
              eq(suppliers.id, supplierId),
            ),
          )
          .returning()
      )[0];
      if (!supplier) {
        throw new NotFoundException('Supplier not found');
      }
      if (
        supplier.document &&
        supplier.kind !== (supplier.document.length === 11 ? 'PERSON' : 'COMPANY')
      ) {
        throw new DomainError('Supplier kind does not match the CPF/CNPJ', HttpStatus.BAD_REQUEST);
      }
      await tx.insert(auditEvents).values(
        this.audit.event({
          organizationId: principal.organizationId,
          actorUserId: principal.userId,
          action: 'supplier.updated',
          entityType: 'supplier',
          entityId: supplier.id,
          payload: { changedFields: Object.keys(input).sort() },
        }),
      );
      return serializeSupplier(supplier);
    });
  }
}

@Controller('suppliers')
export class SuppliersController {
  constructor(private readonly suppliers: SuppliersService) {}

  @Get()
  list(@CurrentTenant() principal: AuthenticatedUser) {
    return this.suppliers.list(principal.organizationId);
  }

  @Get(':id')
  detail(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) supplierId: string,
  ) {
    return this.suppliers.detail(principal.organizationId, supplierId);
  }

  @Post()
  create(
    @CurrentTenant() principal: AuthenticatedUser,
    @Body(new ZodValidationPipe(createSupplierRequestSchema)) input: CreateSupplierRequest,
  ) {
    return this.suppliers.create(principal, input);
  }

  @Patch(':id')
  update(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) supplierId: string,
    @Body(new ZodValidationPipe(updateSupplierRequestSchema)) input: UpdateSupplierRequest,
  ) {
    return this.suppliers.update(principal, supplierId, input);
  }
}

@Module({
  imports: [AuditModule],
  controllers: [SuppliersController],
  providers: [SuppliersService],
})
export class SuppliersModule {}
