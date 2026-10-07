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
  CreateCustomerRequest,
  createCustomerRequestSchema,
  UpdateCustomerRequest,
  updateCustomerRequestSchema,
  uuidSchema,
} from '@kommex/contracts';
import { and, desc, eq, getTableColumns } from 'drizzle-orm';
import { AuditModule, AuditService } from '../audit/audit.module';
import { DomainError, ZodValidationPipe } from '../common/http';
import { DatabaseService } from '../database/database.service';
import { auditEvents, customers, priceLists } from '../database/schema';
import { assertPrivilegedFieldChanges, AuthenticatedUser } from '../identity/identity.module';
import type { AppTransaction } from '../inventory/inventory.ledger';
import { CurrentTenant } from '../tenants/tenants.module';

const protectedCustomerFields = [
  'code',
  'document',
  'stateRegistration',
  'municipalRegistration',
  'taxPayerType',
  'creditLimit',
  'paymentTermsDays',
  'priceListId',
  'status',
] as const;

type CustomerRow = typeof customers.$inferSelect & { priceListName?: string | null };

function serializeCustomer(row: CustomerRow) {
  const { organizationId: _organizationId, ...customer } = row;
  return {
    ...customer,
    creditLimit: customer.creditLimit === null ? null : Number(customer.creditLimit),
    priceListName: customer.priceListName ?? null,
    createdAt: customer.createdAt.toISOString(),
    updatedAt: customer.updatedAt.toISOString(),
  };
}

async function assertPriceList(
  tx: AppTransaction,
  organizationId: string,
  priceListId: string | null | undefined,
) {
  if (!priceListId) return;
  const list = await tx.query.priceLists.findFirst({
    columns: { id: true },
    where: and(eq(priceLists.organizationId, organizationId), eq(priceLists.id, priceListId)),
  });
  if (!list) {
    throw new DomainError('Price list not found', HttpStatus.NOT_FOUND);
  }
}

@Injectable()
export class CustomersService {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  async list(organizationId: string) {
    const rows = await this.database.db
      .select({
        ...getTableColumns(customers),
        priceListName: priceLists.name,
      })
      .from(customers)
      .leftJoin(
        priceLists,
        and(
          eq(priceLists.organizationId, customers.organizationId),
          eq(priceLists.id, customers.priceListId),
        ),
      )
      .where(eq(customers.organizationId, organizationId))
      .orderBy(desc(customers.createdAt));
    return rows.map(serializeCustomer);
  }

  async detail(organizationId: string, customerId: string) {
    const customer = (
      await this.database.db
        .select({
          ...getTableColumns(customers),
          priceListName: priceLists.name,
        })
        .from(customers)
        .leftJoin(
          priceLists,
          and(
            eq(priceLists.organizationId, customers.organizationId),
            eq(priceLists.id, customers.priceListId),
          ),
        )
        .where(and(eq(customers.organizationId, organizationId), eq(customers.id, customerId)))
        .limit(1)
    )[0];
    if (!customer) {
      throw new NotFoundException('Customer not found');
    }
    return serializeCustomer(customer);
  }

  async create(principal: AuthenticatedUser, input: CreateCustomerRequest) {
    assertPrivilegedFieldChanges(
      principal,
      input,
      protectedCustomerFields,
      'customers.privileged_fields',
    );
    const customerId = await this.database.db.transaction(async (tx) => {
      await assertPriceList(tx, principal.organizationId, input.priceListId);
      if (input.document) {
        const duplicate = await tx.query.customers.findFirst({
          columns: { id: true },
          where: and(
            eq(customers.organizationId, principal.organizationId),
            eq(customers.document, input.document),
          ),
        });
        if (duplicate) {
          throw new DomainError('CPF/CNPJ is already registered', HttpStatus.CONFLICT);
        }
      }
      const customer = (
        await tx
          .insert(customers)
          .values({
            organizationId: principal.organizationId,
            ...input,
            creditLimit:
              input.creditLimit == null ? input.creditLimit : input.creditLimit.toFixed(4),
          })
          .returning()
      )[0]!;
      await tx.insert(auditEvents).values(
        this.audit.event({
          organizationId: principal.organizationId,
          actorUserId: principal.userId,
          action: 'customer.created',
          entityType: 'customer',
          entityId: customer.id,
        }),
      );
      return customer.id;
    });
    return this.detail(principal.organizationId, customerId);
  }

  async update(principal: AuthenticatedUser, customerId: string, input: UpdateCustomerRequest) {
    assertPrivilegedFieldChanges(
      principal,
      input,
      protectedCustomerFields,
      'customers.privileged_fields',
    );
    const updatedId = await this.database.db.transaction(async (tx) => {
      if (input.document) {
        const duplicate = await tx.query.customers.findFirst({
          columns: { id: true },
          where: and(
            eq(customers.organizationId, principal.organizationId),
            eq(customers.document, input.document),
          ),
        });
        if (duplicate && duplicate.id !== customerId) {
          throw new DomainError('CPF/CNPJ is already registered', HttpStatus.CONFLICT);
        }
      }
      if ('priceListId' in input) {
        await assertPriceList(tx, principal.organizationId, input.priceListId);
      }
      const customer = (
        await tx
          .update(customers)
          .set({
            ...input,
            creditLimit:
              input.creditLimit == null ? input.creditLimit : input.creditLimit.toFixed(4),
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(customers.organizationId, principal.organizationId),
              eq(customers.id, customerId),
            ),
          )
          .returning()
      )[0];
      if (!customer) {
        throw new NotFoundException('Customer not found');
      }
      if (
        customer.document &&
        customer.kind !== (customer.document.length === 11 ? 'PERSON' : 'COMPANY')
      ) {
        throw new DomainError('Customer kind does not match the CPF/CNPJ', HttpStatus.BAD_REQUEST);
      }
      await tx.insert(auditEvents).values(
        this.audit.event({
          organizationId: principal.organizationId,
          actorUserId: principal.userId,
          action: 'customer.updated',
          entityType: 'customer',
          entityId: customer.id,
          payload: { changedFields: Object.keys(input).sort() },
        }),
      );
      return customer.id;
    });
    return this.detail(principal.organizationId, updatedId);
  }
}

@Controller('customers')
export class CustomersController {
  constructor(private readonly customers: CustomersService) {}

  @Get()
  list(@CurrentTenant() principal: AuthenticatedUser) {
    return this.customers.list(principal.organizationId);
  }

  @Get(':id')
  detail(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) customerId: string,
  ) {
    return this.customers.detail(principal.organizationId, customerId);
  }

  @Post()
  create(
    @CurrentTenant() principal: AuthenticatedUser,
    @Body(new ZodValidationPipe(createCustomerRequestSchema)) input: CreateCustomerRequest,
  ) {
    return this.customers.create(principal, input);
  }

  @Patch(':id')
  update(
    @CurrentTenant() principal: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) customerId: string,
    @Body(new ZodValidationPipe(updateCustomerRequestSchema)) input: UpdateCustomerRequest,
  ) {
    return this.customers.update(principal, customerId, input);
  }
}

@Module({
  imports: [AuditModule],
  controllers: [CustomersController],
  providers: [CustomersService],
})
export class CustomersModule {}
