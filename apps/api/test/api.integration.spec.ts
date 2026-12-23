import { hash } from 'argon2';
import type { StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { NestFastifyApplication } from '@nestjs/platform-fastify';
import { and, eq, sql } from 'drizzle-orm';
import { createApplication } from '../src/main';
import { resetEnvironmentForTests } from '../src/config/environment';
import { DatabaseService } from '../src/database/database.service';
import {
  auditEvents,
  branches,
  inventoryMovements,
  organizationMemberships,
  organizations,
  pickingTasks,
  products,
  purchaseOrders,
  salesOrderItems,
  salesOrders,
  stockBalances,
  users,
  warehouses,
} from '../src/database/schema';

describe('Kommex API integration', () => {
  let container: StartedPostgreSqlContainer | undefined;
  let app: NestFastifyApplication;
  let warehouseA: string;
  let warehouseB: string;
  let organizationA: string;
  let branchA: string;

  beforeAll(async () => {
    const externalDatabaseUrl = process.env.TEST_DATABASE_URL;
    if (externalDatabaseUrl) {
      process.env.DATABASE_URL = externalDatabaseUrl;
    } else {
      const { PostgreSqlContainer } = await import('@testcontainers/postgresql');
      container = await new PostgreSqlContainer('postgres:16-alpine').start();
      process.env.DATABASE_URL = container.getConnectionUri();
    }
    process.env.NODE_ENV = 'test';
    process.env.APP_JWT_SECRET =
      'integration-test-secret-at-least-64-bytes-for-hs256-signing-key-material';
    process.env.APP_SECRETS_KEY =
      'integration-test-data-key-at-least-64-bytes-for-marketplace-secret-sealing';
    process.env.APP_JWT_ISSUER = 'kommex-test';
    resetEnvironmentForTests();
    app = await createApplication();

    const db = app.get(DatabaseService).db;
    const passwordHash = await hash('correct-horse-battery-staple');
    const [orgA, orgB] = await db
      .insert(organizations)
      .values([
        { name: 'Tenant A', slug: 'tenant-a' },
        { name: 'Tenant B', slug: 'tenant-b' },
      ])
      .returning();
    organizationA = orgA!.id;
    const [userA, userB, memberA] = await db
      .insert(users)
      .values([
        { name: 'Admin A', email: 'a@example.com', passwordHash },
        { name: 'Admin B', email: 'b@example.com', passwordHash },
        { name: 'Member A', email: 'member-a@example.com', passwordHash },
      ])
      .returning();
    await db.insert(organizationMemberships).values([
      { organizationId: orgA!.id, userId: userA!.id, role: 'OWNER' },
      { organizationId: orgB!.id, userId: userB!.id, role: 'OWNER' },
      { organizationId: orgA!.id, userId: memberA!.id, role: 'MEMBER' },
    ]);
    const [mainBranch] = await db
      .insert(branches)
      .values({
        organizationId: orgA!.id,
        name: 'Main',
      })
      .returning();
    branchA = mainBranch!.id;
    const [warehouse, secondary] = await db
      .insert(warehouses)
      .values([
        {
          organizationId: orgA!.id,
          branchId: branchA,
          name: 'Main Warehouse',
        },
        {
          organizationId: orgA!.id,
          branchId: branchA,
          name: 'Secondary Warehouse',
        },
      ])
      .returning();
    warehouseA = warehouse!.id;
    warehouseB = secondary!.id;
  });

  afterAll(async () => {
    await app?.close();
    await container?.stop();
  });

  async function login(
    email: string,
    organizationSlug: string,
    password = 'correct-horse-battery-staple',
  ) {
    return app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email, password, organizationSlug },
    });
  }

  let drawerChain: Promise<unknown> = Promise.resolve();

  async function confirmSale(token: string, orderId: string) {
    const detail = await app.inject({
      method: 'GET',
      url: `/api/v1/sales/orders/${orderId}`,
      headers: { authorization: `Bearer ${token}` },
    });
    const order = detail.json() as { warehouseId?: string; total?: number; paymentMode?: string };
    const warehouseId = order.warehouseId ?? warehouseA;
    const run = drawerChain.then(() => openDrawer(token, warehouseId), () => openDrawer(token, warehouseId));
    drawerChain = run.then(
      () => undefined,
      () => undefined,
    );
    const sessionId = await run;
    const total = Number(order.total ?? 0);
    const payload: {
      sessionId: string;
      tenders?: Array<{ method: 'CASH'; amount: number }>;
    } = { sessionId };
    if (order.paymentMode !== 'CREDIT' && total > 0) {
      payload.tenders = [{ method: 'CASH', amount: total }];
    }
    return app.inject({
      method: 'POST',
      url: `/api/v1/sales/orders/${orderId}/confirm`,
      headers: { authorization: `Bearer ${token}` },
      payload,
    });
  }

  async function openDrawer(token: string, warehouseId: string): Promise<string> {
    const headers = { authorization: `Bearer ${token}` };
    const [registers, sessions] = await Promise.all([
      app.inject({ method: 'GET', url: '/api/v1/cash/registers', headers }),
      app.inject({ method: 'GET', url: '/api/v1/cash/sessions', headers }),
    ]);
    const registerRows = registers.json() as Array<{ id: string; warehouseId: string }>;
    const sessionRows = sessions.json() as Array<{ id: string; registerId: string; status: string }>;
    const open = sessionRows.find(
      (session) =>
        session.status === 'OPEN' &&
        registerRows.some((register) => register.id === session.registerId && register.warehouseId === warehouseId),
    );
    if (open) return open.id;
    const stamp = `${Date.now().toString(36)}${Math.random().toString(16).slice(2, 8)}`;
    const register = await app.inject({
      method: 'POST',
      url: '/api/v1/cash/registers',
      headers,
      payload: { branchId: branchA, warehouseId, name: `Caixa ${stamp}`.slice(0, 80) },
    });
    if (register.statusCode !== 201) {
      throw new Error(`Não abriu o caixa de teste: ${register.statusCode} ${register.body}`);
    }
    const session = await app.inject({
      method: 'POST',
      url: '/api/v1/cash/sessions',
      headers,
      payload: {
        registerId: register.json().id as string,
        openingAmount: 0,
        idempotencyKey: `test-drawer-${stamp}`,
      },
    });
    if (session.statusCode !== 201) {
      throw new Error(`Não abriu o turno de teste: ${session.statusCode} ${session.body}`);
    }
    return session.json().id as string;
  }

  it('authenticates memberships and rejects an invalid password', async () => {
    expect((await login('a@example.com', 'tenant-a')).statusCode).toBe(201);
    expect((await login('a@example.com', 'tenant-a', 'wrong-password')).statusCode).toBe(401);
  });

  it('blocks login and open sessions of a deactivated organization and restores them on reactivation', async () => {
    const db = app.get(DatabaseService).db;
    const session = await login('b@example.com', 'tenant-b');
    expect(session.statusCode).toBe(201);
    const headers = { authorization: `Bearer ${session.json().accessToken as string}` };
    expect((await app.inject({ method: 'GET', url: '/api/v1/me', headers })).statusCode).toBe(200);

    await db.update(organizations).set({ active: false }).where(eq(organizations.slug, 'tenant-b'));
    try {
      expect((await app.inject({ method: 'GET', url: '/api/v1/me', headers })).statusCode).toBe(401);
      expect((await login('b@example.com', 'tenant-b')).statusCode).toBe(401);
    } finally {
      await db.update(organizations).set({ active: true }).where(eq(organizations.slug, 'tenant-b'));
    }

    expect((await app.inject({ method: 'GET', url: '/api/v1/me', headers })).statusCode).toBe(200);
    expect((await login('b@example.com', 'tenant-b')).statusCode).toBe(201);
  });

  it('lists warehouses independently from existing stock balances', async () => {
    const tokenA = (await login('a@example.com', 'tenant-a')).json().accessToken as string;
    const tokenB = (await login('b@example.com', 'tenant-b')).json().accessToken as string;

    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/api/v1/inventory/warehouses',
          headers: { authorization: `Bearer ${tokenA}` },
        })
      ).json(),
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: warehouseA,
          branchName: 'Main',
          name: 'Main Warehouse',
          active: true,
        }),
        expect.objectContaining({
          id: warehouseB,
          name: 'Secondary Warehouse',
          active: true,
        }),
      ]),
    );
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/api/v1/inventory/warehouses',
          headers: { authorization: `Bearer ${tokenB}` },
        })
      ).json(),
    ).toEqual([]);
  });

  it('creates and updates warehouses with permission, tenant and deactivation guards', async () => {
    const tokenA = (await login('a@example.com', 'tenant-a')).json().accessToken as string;
    const tokenB = (await login('b@example.com', 'tenant-b')).json().accessToken as string;
    const memberToken = (await login('member-a@example.com', 'tenant-a')).json()
      .accessToken as string;

    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/v1/inventory/warehouses',
          headers: { authorization: `Bearer ${memberToken}` },
          payload: { branchId: branchA, name: 'Restricted Warehouse' },
        })
      ).statusCode,
    ).toBe(403);

    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/inventory/warehouses',
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { branchId: branchA, name: 'Operations Warehouse' },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({
      branchId: branchA,
      branchName: 'Main',
      name: 'Operations Warehouse',
      active: true,
    });
    const warehouseId = created.json().id as string;

    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/v1/inventory/warehouses',
          headers: { authorization: `Bearer ${tokenA}` },
          payload: { branchId: branchA, name: 'operations warehouse' },
        })
      ).statusCode,
    ).toBe(409);
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: `/api/v1/inventory/warehouses/${warehouseId}`,
          headers: { authorization: `Bearer ${tokenB}` },
          payload: { name: 'Cross tenant' },
        })
      ).statusCode,
    ).toBe(404);

    const renamed = await app.inject({
      method: 'PATCH',
      url: `/api/v1/inventory/warehouses/${warehouseId}`,
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { name: 'Overflow Warehouse' },
    });
    expect(renamed.statusCode).toBe(200);
    expect(renamed.json()).toMatchObject({ name: 'Overflow Warehouse', active: true });

    const product = await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { sku: 'WAREHOUSE-GUARD-1', name: 'Warehouse guard product', price: 5 },
    });
    await app.inject({
      method: 'POST',
      url: '/api/v1/inventory/movements',
      headers: { authorization: `Bearer ${tokenA}` },
      payload: {
        warehouseId,
        productId: product.json().id,
        type: 'RECEIPT',
        quantity: 1,
        idempotencyKey: 'warehouse-guard-stock-0001',
        reason: 'Deactivation guard',
      },
    });
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: `/api/v1/inventory/warehouses/${warehouseId}`,
          headers: { authorization: `Bearer ${tokenA}` },
          payload: { active: false },
        })
      ).statusCode,
    ).toBe(409);
  });

  it('updates organization membership state and commission without disabling the global user', async () => {
    const token = (await login('a@example.com', 'tenant-a')).json().accessToken as string;
    const list = await app.inject({
      method: 'GET',
      url: '/api/v1/users',
      headers: { authorization: `Bearer ${token}` },
    });
    const member = list
      .json()
      .find((user: { email: string }) => user.email === 'member-a@example.com') as {
      id: string;
    };
    const updated = await app.inject({
      method: 'PATCH',
      url: `/api/v1/users/${member.id}`,
      headers: { authorization: `Bearer ${token}` },
      payload: { active: false, commissionPercent: 4.5 },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json()).toMatchObject({ active: false, commissionPercent: '4.50' });
    expect((await login('member-a@example.com', 'tenant-a')).statusCode).toBe(401);

    const reactivated = await app.inject({
      method: 'PATCH',
      url: `/api/v1/users/${member.id}`,
      headers: { authorization: `Bearer ${token}` },
      payload: { active: true },
    });
    expect(reactivated.json()).toMatchObject({ active: true, commissionPercent: '4.50' });
    expect((await login('member-a@example.com', 'tenant-a')).statusCode).toBe(201);
  });

  it('isolates customer data by JWT organization', async () => {
    const tokenA = (await login('a@example.com', 'tenant-a')).json().accessToken as string;
    const tokenB = (await login('b@example.com', 'tenant-b')).json().accessToken as string;
    await app.inject({
      method: 'POST',
      url: '/api/v1/customers',
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { name: 'Only Tenant A' },
    });
    const tenantA = await app.inject({
      method: 'GET',
      url: '/api/v1/customers',
      headers: { authorization: `Bearer ${tokenA}` },
    });
    const tenantB = await app.inject({
      method: 'GET',
      url: '/api/v1/customers',
      headers: { authorization: `Bearer ${tokenB}` },
    });
    expect(tenantA.json()).toHaveLength(1);
    expect(tenantB.json()).toHaveLength(0);
  });

  it('creates, details, and updates a complete customer', async () => {
    const tokenA = (await login('a@example.com', 'tenant-a')).json().accessToken as string;
    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/customers',
      headers: { authorization: `Bearer ${tokenA}` },
      payload: {
        kind: 'COMPANY',
        name: 'Kommex Customer',
        tradeName: '',
        document: '11.222.333/0001-81',
        stateRegistration: 'ISENTO',
        taxPayerType: 'EXEMPT',
        email: 'finance@example.com',
        mobile: '+55 11 99999-9999',
        birthDate: '2000-02-29',
        zipCode: '01001-000',
        street: 'Praça da Sé',
        number: '1',
        city: 'São Paulo',
        state: 'SP',
        creditLimit: 1234.5678,
        paymentTermsDays: 30,
        notes: 'Commercial customer',
      },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({
      kind: 'COMPANY',
      name: 'Kommex Customer',
      tradeName: null,
      country: 'Brasil',
      creditLimit: 1234.5678,
      status: 'ACTIVE',
    });
    expect(created.json().code).toMatch(/^C-[A-F0-9]{12}$/);
    expect(new Date(created.json().createdAt).toISOString()).toBe(created.json().createdAt);

    const customerId = created.json().id as string;
    const detail = await app.inject({
      method: 'GET',
      url: `/api/v1/customers/${customerId}`,
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(detail.statusCode).toBe(200);
    expect(detail.json().document).toBe('11222333000181');
    const duplicateDocument = await app.inject({
      method: 'POST',
      url: '/api/v1/customers',
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { name: 'Duplicate canonical document', document: '11222333000181' },
    });
    expect(duplicateDocument.statusCode).toBe(409);

    const updated = await app.inject({
      method: 'PATCH',
      url: `/api/v1/customers/${customerId}`,
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { contactName: 'New contact', creditLimit: 1500, status: 'BLOCKED' },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json()).toMatchObject({
      contactName: 'New contact',
      creditLimit: 1500,
      status: 'BLOCKED',
    });
  });

  it('validates customer dates and hides cross-tenant customer details and updates', async () => {
    const tokenA = (await login('a@example.com', 'tenant-a')).json().accessToken as string;
    const tokenB = (await login('b@example.com', 'tenant-b')).json().accessToken as string;
    const invalid = await app.inject({
      method: 'POST',
      url: '/api/v1/customers',
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { name: 'Invalid Date', birthDate: '2025-02-29' },
    });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json().errors.birthDate).toBeDefined();

    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/customers',
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { name: 'Tenant Secret' },
    });
    const customerId = created.json().id as string;
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/api/v1/customers/${customerId}`,
          headers: { authorization: `Bearer ${tokenB}` },
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: `/api/v1/customers/${customerId}`,
          headers: { authorization: `Bearer ${tokenB}` },
          payload: { name: 'Cross tenant' },
        })
      ).statusCode,
    ).toBe(404);
  });

  it('allows member common work but protects privileged fields', async () => {
    const token = (await login('member-a@example.com', 'tenant-a')).json().accessToken as string;
    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/customers',
      headers: { authorization: `Bearer ${token}` },
      payload: { name: 'Member Customer', phone: '+55 11 3333-3333' },
    });
    expect(created.statusCode).toBe(201);
    const customerId = created.json().id as string;
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: `/api/v1/customers/${customerId}`,
          headers: { authorization: `Bearer ${token}` },
          payload: { contactName: 'Member Contact' },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: `/api/v1/customers/${customerId}`,
          headers: { authorization: `Bearer ${token}` },
          payload: { status: 'BLOCKED' },
        })
      ).statusCode,
    ).toBe(403);

    const product = await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      headers: { authorization: `Bearer ${token}` },
      payload: { sku: 'MEMBER-PRODUCT', name: 'Member Product', price: 12 },
    });
    expect(product.statusCode).toBe(201);
    const productId = product.json().id as string;
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: `/api/v1/products/${productId}`,
          headers: { authorization: `Bearer ${token}` },
          payload: { name: 'Member Updated Product' },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: `/api/v1/products/${productId}`,
          headers: { authorization: `Bearer ${token}` },
          payload: { costPrice: 5 },
        })
      ).statusCode,
    ).toBe(403);
  });

  it('creates, details, and updates a complete product with active compatibility', async () => {
    const tokenA = (await login('a@example.com', 'tenant-a')).json().accessToken as string;
    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      headers: { authorization: `Bearer ${tokenA}` },
      payload: {
        sku: 'COMPLETE-1',
        barcode: '7891234567890',
        kind: 'PRODUCT',
        name: 'Complete Product',
        category: 'General',
        brand: 'Kommex',
        unit: 'UN',
        costPrice: 5.25,
        price: 10.5,
        minimumPrice: 8,
        wholesalePrice: 9,
        trackStock: true,
        minimumStock: 2,
        maximumStock: 100,
        ncm: '12345678',
        cest: '1234567',
        originCode: '0',
        taxRate: 18,
        grossWeight: 1.2,
        netWeight: 1,
        dimensionsLength: 10,
        dimensionsWidth: 5,
        dimensionsHeight: 2,
      },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({
      sku: 'COMPLETE-1',
      costPrice: 5.25,
      price: 10.5,
      minimumStock: 2,
      maximumStock: 100,
      status: 'ACTIVE',
      active: true,
    });

    const productId = created.json().id as string;
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/api/v1/products/${productId}`,
          headers: { authorization: `Bearer ${tokenA}` },
        })
      ).statusCode,
    ).toBe(200);
    const updated = await app.inject({
      method: 'PATCH',
      url: `/api/v1/products/${productId}`,
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { name: 'Updated Product', status: 'INACTIVE' },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json()).toMatchObject({
      name: 'Updated Product',
      status: 'INACTIVE',
      active: false,
    });
  });

  it('validates product coherence and isolates product details', async () => {
    const tokenA = (await login('a@example.com', 'tenant-a')).json().accessToken as string;
    const tokenB = (await login('b@example.com', 'tenant-b')).json().accessToken as string;
    const invalid = await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      headers: { authorization: `Bearer ${tokenA}` },
      payload: {
        sku: 'INVALID-LIMITS',
        name: 'Invalid limits',
        price: 10,
        minimumStock: 20,
        maximumStock: 10,
      },
    });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json().errors.maximumStock).toBeDefined();

    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { sku: 'TENANT-PRODUCT', name: 'Tenant Product', price: 10 },
    });
    const productId = created.json().id as string;
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/api/v1/products/${productId}`,
          headers: { authorization: `Bearer ${tokenB}` },
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: `/api/v1/products/${productId}`,
          headers: { authorization: `Bearer ${tokenB}` },
          payload: { name: 'Cross tenant' },
        })
      ).statusCode,
    ).toBe(404);
  });

  it('supports supplier CRUD, tenant isolation, and member field permissions', async () => {
    const tokenA = (await login('a@example.com', 'tenant-a')).json().accessToken as string;
    const tokenB = (await login('b@example.com', 'tenant-b')).json().accessToken as string;
    const memberToken = (await login('member-a@example.com', 'tenant-a')).json()
      .accessToken as string;

    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/suppliers',
      headers: { authorization: `Bearer ${tokenA}` },
      payload: {
        kind: 'COMPANY',
        name: 'Kommex Supplier',
        tradeName: '',
        document: '99.888.777/0001-00',
        stateRegistration: '123456',
        municipalRegistration: '654321',
        taxPayerType: 'CONTRIBUTOR',
        contactName: 'Purchasing Contact',
        email: 'supplier@example.com',
        phone: '+55 11 3333-4444',
        mobile: '+55 11 99999-8888',
        zipCode: '01001-000',
        street: 'Praça da Sé',
        number: '100',
        district: 'Sé',
        city: 'São Paulo',
        state: 'SP',
        notes: 'Preferred supplier',
      },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({
      kind: 'COMPANY',
      name: 'Kommex Supplier',
      tradeName: null,
      country: 'Brasil',
      status: 'ACTIVE',
    });
    expect(created.json().code).toMatch(/^S-[A-F0-9]{12}$/);

    const supplierId = created.json().id as string;
    const detail = await app.inject({
      method: 'GET',
      url: `/api/v1/suppliers/${supplierId}`,
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(detail.statusCode).toBe(200);
    expect(detail.json().document).toBe('99888777000100');

    const updated = await app.inject({
      method: 'PATCH',
      url: `/api/v1/suppliers/${supplierId}`,
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { contactName: 'Updated Contact', status: 'INACTIVE' },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json()).toMatchObject({
      contactName: 'Updated Contact',
      status: 'INACTIVE',
    });

    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/api/v1/suppliers/${supplierId}`,
          headers: { authorization: `Bearer ${tokenB}` },
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: `/api/v1/suppliers/${supplierId}`,
          headers: { authorization: `Bearer ${tokenB}` },
          payload: { name: 'Cross tenant' },
        })
      ).statusCode,
    ).toBe(404);

    const memberSupplier = await app.inject({
      method: 'POST',
      url: '/api/v1/suppliers',
      headers: { authorization: `Bearer ${memberToken}` },
      payload: { name: 'Member Supplier', contactName: 'Member Contact' },
    });
    expect(memberSupplier.statusCode).toBe(201);
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: `/api/v1/suppliers/${memberSupplier.json().id}`,
          headers: { authorization: `Bearer ${memberToken}` },
          payload: { phone: '+55 11 2222-3333' },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: `/api/v1/suppliers/${memberSupplier.json().id}`,
          headers: { authorization: `Bearer ${memberToken}` },
          payload: { document: '11.122.233/0001-83' },
        })
      ).statusCode,
    ).toBe(403);
  });

  it('lists, details and posts a multi-item inventory count with tenant isolation', async () => {
    const token = (await login('a@example.com', 'tenant-a')).json().accessToken as string;
    const tenantBToken = (await login('b@example.com', 'tenant-b')).json().accessToken as string;
    const productIds: string[] = [];
    for (const [sku, name] of [
      ['COUNT-MULTI-1', 'Count first product'],
      ['COUNT-MULTI-2', 'Count second product'],
    ]) {
      const product = await app.inject({
        method: 'POST',
        url: '/api/v1/products',
        headers: { authorization: `Bearer ${token}` },
        payload: { sku, name, price: 10 },
      });
      productIds.push(product.json().id as string);
    }

    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/inventory/counts',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        warehouseId: warehouseA,
        idempotencyKey: 'multi-item-count-0001',
        items: [
          { productId: productIds[0], countedQuantity: 3 },
          { productId: productIds[1], countedQuantity: 7.5 },
        ],
      },
    });
    expect(created.statusCode).toBe(201);
    const countId = created.json().id as string;

    const list = await app.inject({
      method: 'GET',
      url: '/api/v1/inventory/counts',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(list.json()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: countId, status: 'DRAFT', itemCount: 2 }),
      ]),
    );
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/api/v1/inventory/counts/${countId}`,
          headers: { authorization: `Bearer ${tenantBToken}` },
        })
      ).statusCode,
    ).toBe(404);

    const detail = await app.inject({
      method: 'GET',
      url: `/api/v1/inventory/counts/${countId}`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(detail.json()).toMatchObject({
      id: countId,
      itemCount: 2,
      items: expect.arrayContaining([
        expect.objectContaining({ productId: productIds[0], countedQuantity: 3 }),
        expect.objectContaining({ productId: productIds[1], countedQuantity: 7.5 }),
      ]),
    });

    const posted = await app.inject({
      method: 'POST',
      url: `/api/v1/inventory/counts/${countId}/post`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(posted.statusCode).toBe(200);
    expect(posted.json()).toMatchObject({ status: 'POSTED', idempotent: false });
    const reposted = await app.inject({
      method: 'POST',
      url: `/api/v1/inventory/counts/${countId}/post`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(reposted.json()).toMatchObject({ status: 'POSTED', idempotent: true });
  });

  it('atomically edits sales drafts, swaps reservations and rolls back failed replacements', async () => {
    const token = (await login('a@example.com', 'tenant-a')).json().accessToken as string;
    const tenantBToken = (await login('b@example.com', 'tenant-b')).json().accessToken as string;
    const productIds: string[] = [];
    for (const [sku, name] of [
      ['SALE-EDIT-1', 'Sale edit first'],
      ['SALE-EDIT-2', 'Sale edit second'],
    ]) {
      const product = await app.inject({
        method: 'POST',
        url: '/api/v1/products',
        headers: { authorization: `Bearer ${token}` },
        payload: { sku, name, price: 12 },
      });
      productIds.push(product.json().id as string);
      await app.inject({
        method: 'POST',
        url: '/api/v1/inventory/movements',
        headers: { authorization: `Bearer ${token}` },
        payload: {
          warehouseId: warehouseA,
          productId: product.json().id,
          type: 'RECEIPT',
          quantity: 10,
          idempotencyKey: `sale-edit-stock-${productIds.length}`,
          reason: 'Draft edit stock',
        },
      });
    }
    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/sales/orders',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        warehouseId: warehouseA,
        idempotencyKey: 'sale-edit-draft-0001',
        items: [{ productId: productIds[0], quantity: 3 }],
      },
    });
    const orderId = created.json().id as string;
    const updated = await app.inject({
      method: 'PATCH',
      url: `/api/v1/sales/orders/${orderId}`,
      headers: { authorization: `Bearer ${token}` },
      payload: {
        warehouseId: warehouseA,
        items: [{ productId: productIds[1], quantity: 4 }],
      },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json()).toMatchObject({
      id: orderId,
      status: 'DRAFT',
      items: [expect.objectContaining({ productId: productIds[1], quantity: 4 })],
    });

    const stock = (
      await app.inject({
        method: 'GET',
        url: '/api/v1/inventory/stock',
        headers: { authorization: `Bearer ${token}` },
      })
    ).json() as Array<{ productId: string; reservedQuantity: number }>;
    expect(stock.find((row) => row.productId === productIds[0])?.reservedQuantity).toBe(0);
    expect(stock.find((row) => row.productId === productIds[1])?.reservedQuantity).toBe(4);

    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: `/api/v1/sales/orders/${orderId}`,
          headers: { authorization: `Bearer ${tenantBToken}` },
          payload: {
            warehouseId: warehouseA,
            items: [{ productId: productIds[1], quantity: 1 }],
          },
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: `/api/v1/sales/orders/${orderId}`,
          headers: { authorization: `Bearer ${token}` },
          payload: {
            warehouseId: warehouseA,
            items: [{ productId: productIds[1], quantity: 100 }],
          },
        })
      ).statusCode,
    ).toBe(409);
    const afterFailure = await app.inject({
      method: 'GET',
      url: `/api/v1/sales/orders/${orderId}`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(afterFailure.json().items).toEqual([
      expect.objectContaining({ productId: productIds[1], quantity: 4 }),
    ]);

    const concurrentUpdates = await Promise.all(
      [5, 6].map((quantity) =>
        app.inject({
          method: 'PATCH',
          url: `/api/v1/sales/orders/${orderId}`,
          headers: { authorization: `Bearer ${token}` },
          payload: {
            warehouseId: warehouseA,
            items: [{ productId: productIds[1], quantity }],
          },
        }),
      ),
    );
    expect(concurrentUpdates.map((response) => response.statusCode)).toEqual([200, 200]);
    const afterConcurrency = await app.inject({
      method: 'GET',
      url: `/api/v1/sales/orders/${orderId}`,
      headers: { authorization: `Bearer ${token}` },
    });
    const finalQuantity = afterConcurrency.json().items[0].quantity as number;
    expect([5, 6]).toContain(finalQuantity);
    const stockAfterConcurrency = (
      await app.inject({
        method: 'GET',
        url: '/api/v1/inventory/stock',
        headers: { authorization: `Bearer ${token}` },
      })
    )
      .json()
      .find((row: { productId: string }) => row.productId === productIds[1]);
    expect(stockAfterConcurrency.reservedQuantity).toBe(finalQuantity);

    await confirmSale(token, orderId);
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: `/api/v1/sales/orders/${orderId}`,
          headers: { authorization: `Bearer ${token}` },
          payload: {
            warehouseId: warehouseA,
            items: [{ productId: productIds[1], quantity: 2 }],
          },
        })
      ).statusCode,
    ).toBe(409);
  });

  it('edits purchase drafts and rejects cross-tenant or non-draft changes', async () => {
    const token = (await login('a@example.com', 'tenant-a')).json().accessToken as string;
    const tenantBToken = (await login('b@example.com', 'tenant-b')).json().accessToken as string;
    const supplier = await app.inject({
      method: 'POST',
      url: '/api/v1/suppliers',
      headers: { authorization: `Bearer ${token}` },
      payload: { name: 'Editable purchase supplier' },
    });
    const product = await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      headers: { authorization: `Bearer ${token}` },
      payload: { sku: 'PURCHASE-EDIT-1', name: 'Editable purchase product', price: 20 },
    });
    const order = await app.inject({
      method: 'POST',
      url: '/api/v1/purchases/orders',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        supplierId: supplier.json().id,
        warehouseId: warehouseA,
        idempotencyKey: 'purchase-edit-draft-0001',
        items: [{ productId: product.json().id, quantity: 2, unitCost: 5 }],
      },
    });
    const orderId = order.json().id as string;
    const payload = {
      supplierId: supplier.json().id,
      warehouseId: warehouseA,
      notes: 'Updated draft',
      items: [{ productId: product.json().id, quantity: 3, unitCost: 7.5 }],
    };
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: `/api/v1/purchases/orders/${orderId}`,
          headers: { authorization: `Bearer ${tenantBToken}` },
          payload,
        })
      ).statusCode,
    ).toBe(404);
    const updated = await app.inject({
      method: 'PATCH',
      url: `/api/v1/purchases/orders/${orderId}`,
      headers: { authorization: `Bearer ${token}` },
      payload,
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json()).toMatchObject({
      id: orderId,
      status: 'DRAFT',
      notes: 'Updated draft',
      total: 22.5,
      items: [expect.objectContaining({ quantity: 3, unitCost: 7.5, lineTotal: 22.5 })],
    });
    await app.inject({
      method: 'POST',
      url: `/api/v1/purchases/orders/${orderId}/approve`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: `/api/v1/purchases/orders/${orderId}`,
          headers: { authorization: `Bearer ${token}` },
          payload,
        })
      ).statusCode,
    ).toBe(409);
    await app.inject({
      method: 'POST',
      url: `/api/v1/purchases/orders/${orderId}/cancel`,
      headers: { authorization: `Bearer ${token}` },
    });
  });

  it('handles purchase lifecycle and concurrent receipt atomically', async () => {
    const token = (await login('a@example.com', 'tenant-a')).json().accessToken as string;
    const tenantBToken = (await login('b@example.com', 'tenant-b')).json().accessToken as string;
    const memberToken = (await login('member-a@example.com', 'tenant-a')).json()
      .accessToken as string;

    const supplier = await app.inject({
      method: 'POST',
      url: '/api/v1/suppliers',
      headers: { authorization: `Bearer ${token}` },
      payload: { name: 'Purchase Supplier' },
    });
    const supplierId = supplier.json().id as string;
    const product = await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        sku: 'PURCHASE-PRODUCT',
        name: 'Purchased Product',
        price: 25,
        costPrice: 4,
      },
    });
    const productId = product.json().id as string;
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/v1/inventory/movements',
          headers: { authorization: `Bearer ${token}` },
          payload: {
            warehouseId: warehouseA,
            productId,
            type: 'RECEIPT',
            quantity: 2,
            idempotencyKey: 'purchase-opening-stock-0001',
            reason: 'Opening stock',
          },
        })
      ).statusCode,
    ).toBe(201);
    const payload = {
      supplierId,
      warehouseId: warehouseA,
      idempotencyKey: 'purchase-test-0001',
      notes: 'Negotiated purchase',
      items: [{ productId, quantity: 7.5, unitCost: 8.125 }],
    };

    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/purchases/orders',
      headers: { authorization: `Bearer ${token}` },
      payload,
    });
    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({
      supplierName: 'Purchase Supplier',
      warehouseName: 'Main Warehouse',
      status: 'DRAFT',
      total: 60.94,
      idempotent: false,
      items: [
        {
          productId,
          productName: 'Purchased Product',
          sku: 'PURCHASE-PRODUCT',
          quantity: 7.5,
          unitCost: 8.125,
          lineTotal: 60.94,
        },
      ],
    });
    expect(created.json().number).toMatch(/^PO-[A-F0-9]{12}$/);
    const orderId = created.json().id as string;

    const duplicate = await app.inject({
      method: 'POST',
      url: '/api/v1/purchases/orders',
      headers: { authorization: `Bearer ${token}` },
      payload,
    });
    expect(duplicate.statusCode).toBe(201);
    expect(duplicate.json()).toMatchObject({ id: orderId, idempotent: true });

    const openDashboard = await app.inject({
      method: 'GET',
      url: '/api/v1/dashboard',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(openDashboard.json().suppliers).toBeGreaterThanOrEqual(1);
    expect(openDashboard.json().openPurchaseOrders).toBe(1);
    const tenantBDashboard = await app.inject({
      method: 'GET',
      url: '/api/v1/dashboard',
      headers: { authorization: `Bearer ${tenantBToken}` },
    });
    expect(tenantBDashboard.json()).toMatchObject({ suppliers: 0, openPurchaseOrders: 0 });

    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/api/v1/purchases/orders/${orderId}`,
          headers: { authorization: `Bearer ${tenantBToken}` },
        })
      ).statusCode,
    ).toBe(404);
    const list = await app.inject({
      method: 'GET',
      url: '/api/v1/purchases/orders',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(list.json()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: orderId,
          supplierName: 'Purchase Supplier',
          warehouseName: 'Main Warehouse',
          items: [expect.objectContaining({ productName: 'Purchased Product' })],
        }),
      ]),
    );

    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/v1/purchases/orders/${orderId}/approve`,
          headers: { authorization: `Bearer ${memberToken}` },
        })
      ).statusCode,
    ).toBe(403);
    const approved = await app.inject({
      method: 'POST',
      url: `/api/v1/purchases/orders/${orderId}/approve`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(approved.json()).toMatchObject({ status: 'APPROVED', idempotent: false });
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/v1/purchases/orders/${orderId}/approve`,
          headers: { authorization: `Bearer ${token}` },
        })
      ).json().idempotent,
    ).toBe(true);

    const receipts = await Promise.all([
      app.inject({
        method: 'POST',
        url: `/api/v1/purchases/orders/${orderId}/receive`,
        headers: { authorization: `Bearer ${token}` },
      }),
      app.inject({
        method: 'POST',
        url: `/api/v1/purchases/orders/${orderId}/receive`,
        headers: { authorization: `Bearer ${token}` },
      }),
    ]);
    expect(receipts.map((response) => response.statusCode)).toEqual([200, 200]);
    expect(receipts.map((response) => response.json().idempotent).sort()).toEqual([false, true]);
    expect(receipts[0]!.json().status).toBe('RECEIVED');
    expect(receipts[1]!.json().status).toBe('RECEIVED');

    const db = app.get(DatabaseService).db;
    const [balance] = await db
      .select()
      .from(stockBalances)
      .where(
        and(eq(stockBalances.warehouseId, warehouseA), eq(stockBalances.productId, productId)),
      );
    expect(Number(balance!.quantity)).toBe(9.5);
    const movements = await db
      .select()
      .from(inventoryMovements)
      .where(
        and(
          eq(inventoryMovements.referenceId, orderId),
          eq(inventoryMovements.productId, productId),
        ),
      );
    expect(movements).toHaveLength(1);
    expect(movements[0]).toMatchObject({
      type: 'RECEIPT',
      referenceId: orderId,
      idempotencyKey: `purchase-order:${orderId}:${productId}`,
    });
    const [updatedProduct] = await db.select().from(products).where(eq(products.id, productId));
    expect(Number(updatedProduct!.costPrice)).toBe(8.125);

    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/v1/purchases/orders/${orderId}/receive`,
          headers: { authorization: `Bearer ${token}` },
        })
      ).json().idempotent,
    ).toBe(true);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/v1/purchases/orders/${orderId}/cancel`,
          headers: { authorization: `Bearer ${token}` },
        })
      ).statusCode,
    ).toBe(409);

    const cancelOrder = await app.inject({
      method: 'POST',
      url: '/api/v1/purchases/orders',
      headers: { authorization: `Bearer ${token}` },
      payload: { ...payload, idempotencyKey: 'purchase-test-cancel-0001' },
    });
    const cancelOrderId = cancelOrder.json().id as string;
    const canceled = await app.inject({
      method: 'POST',
      url: `/api/v1/purchases/orders/${cancelOrderId}/cancel`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(canceled.json()).toMatchObject({ status: 'CANCELED', idempotent: false });
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/v1/purchases/orders/${cancelOrderId}/cancel`,
          headers: { authorization: `Bearer ${token}` },
        })
      ).json().idempotent,
    ).toBe(true);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/v1/purchases/orders/${cancelOrderId}/approve`,
          headers: { authorization: `Bearer ${token}` },
        })
      ).statusCode,
    ).toBe(409);
    const closedDashboard = await app.inject({
      method: 'GET',
      url: '/api/v1/dashboard',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(closedDashboard.json().openPurchaseOrders).toBe(0);

    const duplicateOrders = await db
      .select({ id: purchaseOrders.id })
      .from(purchaseOrders)
      .where(eq(purchaseOrders.idempotencyKey, 'purchase-test-0001'));
    expect(duplicateOrders).toHaveLength(1);
    const purchaseAudits = await db
      .select()
      .from(auditEvents)
      .where(and(eq(auditEvents.entityType, 'purchase_order'), eq(auditEvents.entityId, orderId)));
    expect(purchaseAudits.map((event) => event.action).sort()).toEqual([
      'purchase_order.approved',
      'purchase_order.created',
      'purchase_order.received',
    ]);
  });

  it('keeps movements and sales confirmation atomic and idempotent', async () => {
    const token = (await login('a@example.com', 'tenant-a')).json().accessToken as string;
    const productResponse = await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      headers: { authorization: `Bearer ${token}` },
      payload: { sku: 'P-1', name: 'Product', price: 12.5 },
    });
    const productId = productResponse.json().id as string;
    const movement = {
      warehouseId: warehouseA,
      productId,
      type: 'RECEIPT',
      quantity: 10,
      idempotencyKey: 'receipt-test-0001',
      reason: 'Initial stock',
    };
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/v1/inventory/movements',
          headers: { authorization: `Bearer ${token}` },
          payload: movement,
        })
      ).statusCode,
    ).toBe(201);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/v1/inventory/movements',
          headers: { authorization: `Bearer ${token}` },
          payload: movement,
        })
      ).json().idempotent,
    ).toBe(true);

    const order = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/sales/orders',
        headers: { authorization: `Bearer ${token}` },
        payload: {
          warehouseId: warehouseA,
          idempotencyKey: 'sales-test-0001',
          items: [{ productId, quantity: 3 }],
        },
      })
    ).json();
    const detail = (
      await app.inject({
        method: 'GET',
        url: `/api/v1/sales/orders/${order.id}`,
        headers: { authorization: `Bearer ${token}` },
      })
    ).json();
    expect(detail.warehouseName).toBe('Main Warehouse');
    expect(detail.items).toEqual([
      expect.objectContaining({
        productId,
        productName: 'Product',
        quantity: 3,
        unitPrice: 12.5,
        lineTotal: 37.5,
      }),
    ]);

    expect(
      (
        await confirmSale(token, order.id)
      ).json().idempotent,
    ).toBe(false);
    expect(
      (
        await confirmSale(token, order.id)
      ).json().idempotent,
    ).toBe(true);

    const stock = (
      await app.inject({
        method: 'GET',
        url: '/api/v1/inventory/stock',
        headers: { authorization: `Bearer ${token}` },
      })
    ).json();
    expect(
      stock.find((balance: { productId: string }) => balance.productId === productId).quantity,
    ).toBe(10);
  });

  it('applies price lists, reservations, transfers and returns atomically', async () => {
    const token = (await login('a@example.com', 'tenant-a')).json().accessToken as string;
    const memberToken = (await login('member-a@example.com', 'tenant-a')).json()
      .accessToken as string;

    const product = await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      headers: { authorization: `Bearer ${token}` },
      payload: { sku: 'P-OPS-1', name: 'Ops Product', price: 10, minimumPrice: 8 },
    });
    expect(product.statusCode).toBe(201);
    const productId = product.json().id as string;

    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/v1/pricing/lists',
          headers: { authorization: `Bearer ${memberToken}` },
          payload: { name: 'Atacado', kind: 'WHOLESALE' },
        })
      ).statusCode,
    ).toBe(403);

    const priceList = await app.inject({
      method: 'POST',
      url: '/api/v1/pricing/lists',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        name: 'Atacado',
        kind: 'WHOLESALE',
        isDefault: true,
        items: [{ productId, price: 9.5 }],
      },
    });
    expect(priceList.statusCode).toBe(201);
    const priceListId = priceList.json().id as string;
    expect(priceList.json()).toMatchObject({
      name: 'Atacado',
      isDefault: true,
      items: [expect.objectContaining({ productId, price: 9.5 })],
    });

    const customer = await app.inject({
      method: 'POST',
      url: '/api/v1/customers',
      headers: { authorization: `Bearer ${token}` },
      payload: { name: 'Wholesale Buyer', priceListId },
    });
    expect(customer.statusCode).toBe(201);
    expect(customer.json()).toMatchObject({ priceListId, priceListName: 'Atacado' });
    const customerId = customer.json().id as string;

    const resolved = await app.inject({
      method: 'GET',
      url: `/api/v1/pricing/resolve?productId=${productId}&customerId=${customerId}`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(resolved.json()).toMatchObject({
      productId,
      unitPrice: 9.5,
      source: 'PRICE_LIST',
      priceListId,
    });

    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/v1/inventory/movements',
          headers: { authorization: `Bearer ${token}` },
          payload: {
            warehouseId: warehouseA,
            productId,
            type: 'RECEIPT',
            quantity: 10,
            idempotencyKey: 'ops-receipt-0001',
            reason: 'Initial stock',
          },
        })
      ).statusCode,
    ).toBe(201);

    const firstDraft = await app.inject({
      method: 'POST',
      url: '/api/v1/sales/orders',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        warehouseId: warehouseA,
        customerId,
        idempotencyKey: 'ops-sale-reserve-0001',
        items: [{ productId, quantity: 7 }],
      },
    });
    expect(firstDraft.statusCode).toBe(201);
    expect(firstDraft.json()).toMatchObject({
      reserved: true,
      priceListId,
      items: [expect.objectContaining({ unitPrice: 9.5, lineTotal: 66.5 })],
    });

    const stockAfterReserve = (
      await app.inject({
        method: 'GET',
        url: '/api/v1/inventory/stock',
        headers: { authorization: `Bearer ${token}` },
      })
    ).json() as Array<{
      productId: string;
      warehouseId: string;
      quantity: number;
      reservedQuantity: number;
      availableQuantity: number;
    }>;
    const reservedBalance = stockAfterReserve.find(
      (row) => row.productId === productId && row.warehouseId === warehouseA,
    );
    expect(reservedBalance).toMatchObject({
      quantity: 10,
      reservedQuantity: 7,
      availableQuantity: 3,
    });

    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/v1/sales/orders',
          headers: { authorization: `Bearer ${token}` },
          payload: {
            warehouseId: warehouseA,
            customerId,
            idempotencyKey: 'ops-sale-reserve-0002',
            items: [{ productId, quantity: 4 }],
          },
        })
      ).statusCode,
    ).toBe(409);

    const cancelable = await app.inject({
      method: 'POST',
      url: '/api/v1/sales/orders',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        warehouseId: warehouseA,
        customerId,
        idempotencyKey: 'ops-sale-cancel-0001',
        items: [{ productId, quantity: 2 }],
      },
    });
    expect(cancelable.statusCode).toBe(201);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/v1/sales/orders/${cancelable.json().id}/cancel`,
          headers: { authorization: `Bearer ${token}` },
        })
      ).json(),
    ).toMatchObject({ status: 'CANCELED', idempotent: false });
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/v1/sales/orders/${cancelable.json().id}/cancel`,
          headers: { authorization: `Bearer ${token}` },
        })
      ).json().idempotent,
    ).toBe(true);

    const confirmed = await confirmSale(token, firstDraft.json().id as string);
    expect(confirmed.json()).toMatchObject({ status: 'PICKING', idempotent: false });

    // Novo comportamento WMS: confirmação mantém reserva, não consome estoque
    // Estoque só é consumido na expedição (createShipment)
    const stockAfterConfirm = (
      await app.inject({
        method: 'GET',
        url: '/api/v1/inventory/stock',
        headers: { authorization: `Bearer ${token}` },
      })
    )
      .json()
      .find(
        (row: { productId: string; warehouseId: string }) =>
          row.productId === productId && row.warehouseId === warehouseA,
      );
    expect(stockAfterConfirm).toMatchObject({
      quantity: 10, // Estoque on-hand mantido (não consumido no confirm)
      reservedQuantity: 7, // Reserva mantida para WMS
      availableQuantity: 3,
    });

    const transfer = await app.inject({
      method: 'POST',
      url: '/api/v1/inventory/transfers',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        fromWarehouseId: warehouseA,
        toWarehouseId: warehouseB,
        idempotencyKey: 'ops-transfer-0001',
        items: [{ productId, quantity: 1 }],
      },
    });
    expect(transfer.statusCode).toBe(201);
    const completedTransfer = await app.inject({
      method: 'POST',
      url: `/api/v1/inventory/transfers/${transfer.json().id}/complete`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(completedTransfer.json()).toMatchObject({ status: 'COMPLETED', idempotent: false });
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/v1/inventory/transfers/${transfer.json().id}/complete`,
          headers: { authorization: `Bearer ${token}` },
        })
      ).json().idempotent,
    ).toBe(true);

    const stockAfterTransfer = (
      await app.inject({
        method: 'GET',
        url: '/api/v1/inventory/stock',
        headers: { authorization: `Bearer ${token}` },
      })
    ).json() as Array<{ productId: string; warehouseId: string; quantity: number }>;
    expect(
      stockAfterTransfer.find(
        (row) => row.productId === productId && row.warehouseId === warehouseA,
      )?.quantity,
    ).toBe(9);
    expect(
      stockAfterTransfer.find(
        (row) => row.productId === productId && row.warehouseId === warehouseB,
      )?.quantity,
    ).toBe(1);

    const salesReturn = await app.inject({
      method: 'POST',
      url: '/api/v1/sales/returns',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        salesOrderId: firstDraft.json().id,
        idempotencyKey: 'ops-sales-return-0001',
        items: [{ productId, quantity: 2 }],
      },
    });
    expect(salesReturn.statusCode).toBe(201);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/v1/sales/returns/${salesReturn.json().id}/confirm`,
          headers: { authorization: `Bearer ${memberToken}` },
        })
      ).statusCode,
    ).toBe(403);
    const confirmedReturn = await app.inject({
      method: 'POST',
      url: `/api/v1/sales/returns/${salesReturn.json().id}/confirm`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(confirmedReturn.json()).toMatchObject({
      status: 'CONFIRMED',
      total: 19,
      idempotent: false,
    });
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/api/v1/inventory/stock',
          headers: { authorization: `Bearer ${token}` },
        })
      )
        .json()
        .find(
          (row: { productId: string; warehouseId: string }) =>
            row.productId === productId && row.warehouseId === warehouseA,
        ).quantity,
    ).toBe(9);

    const supplier = await app.inject({
      method: 'POST',
      url: '/api/v1/suppliers',
      headers: { authorization: `Bearer ${token}` },
      payload: { name: 'Return Supplier' },
    });
    const purchase = await app.inject({
      method: 'POST',
      url: '/api/v1/purchases/orders',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        supplierId: supplier.json().id,
        warehouseId: warehouseA,
        idempotencyKey: 'ops-purchase-return-0001',
        items: [{ productId, quantity: 2, unitCost: 4 }],
      },
    });
    await app.inject({
      method: 'POST',
      url: `/api/v1/purchases/orders/${purchase.json().id}/approve`,
      headers: { authorization: `Bearer ${token}` },
    });
    await app.inject({
      method: 'POST',
      url: `/api/v1/purchases/orders/${purchase.json().id}/receive`,
      headers: { authorization: `Bearer ${token}` },
    });
    const purchaseReturn = await app.inject({
      method: 'POST',
      url: '/api/v1/purchases/returns',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        purchaseOrderId: purchase.json().id,
        idempotencyKey: 'ops-purchase-return-doc-0001',
        items: [{ productId, quantity: 1 }],
      },
    });
    expect(purchaseReturn.statusCode).toBe(201);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/v1/purchases/returns/${purchaseReturn.json().id}/confirm`,
          headers: { authorization: `Bearer ${token}` },
        })
      ).json(),
    ).toMatchObject({ status: 'CONFIRMED', total: 4, idempotent: false });
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/api/v1/inventory/stock',
          headers: { authorization: `Bearer ${token}` },
        })
      )
        .json()
        .find(
          (row: { productId: string; warehouseId: string }) =>
            row.productId === productId && row.warehouseId === warehouseA,
        ).quantity,
    ).toBe(10);

    const dashboard = await app.inject({
      method: 'GET',
      url: '/api/v1/dashboard',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(dashboard.json().reservedStockQuantity).toBeGreaterThanOrEqual(0);
    expect(dashboard.json().openTransfers).toBe(0);
  });

  it('generates store codes, automatic minimum stock, locations and NF-e import', async () => {
    const token = (await login('a@example.com', 'tenant-a')).json().accessToken as string;
    const generated = await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      headers: { authorization: `Bearer ${token}` },
      payload: { name: 'Generated Code Product', price: 8 },
    });
    expect(generated.statusCode).toBe(201);
    expect(generated.json().sku).toMatch(/^P-[A-Z0-9]+$/);
    expect(generated.json().code).toBe(generated.json().sku);
    expect(generated.json().minimumStockMode).toBe('AUTOMATIC');

    const sold = await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      headers: { authorization: `Bearer ${token}` },
      payload: { sku: 'GIRO-AUTO-1', name: 'High Velocity Item', price: 10 },
    });
    const soldId = sold.json().id as string;
    await app.inject({
      method: 'POST',
      url: '/api/v1/inventory/movements',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        warehouseId: warehouseA,
        productId: soldId,
        type: 'RECEIPT',
        quantity: 40,
        idempotencyKey: 'ops-auto-min-receipt-0001',
        reason: 'Seed stock',
      },
    });
    const sale = await app.inject({
      method: 'POST',
      url: '/api/v1/sales/orders',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        warehouseId: warehouseA,
        idempotencyKey: 'ops-auto-min-sale-0001',
        items: [{ productId: soldId, quantity: 30 }],
      },
    });
    await confirmSale(token, sale.json().id as string);
    const productAfterSale = await app.inject({
      method: 'GET',
      url: `/api/v1/products/${soldId}`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(productAfterSale.json()).toMatchObject({
      suggestedMinimumStock: 17,
      effectiveMinimumStock: 17,
      minimumStockSource: 'AUTOMATIC',
    });

    const location = await app.inject({
      method: 'POST',
      url: '/api/v1/inventory/locations',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        warehouseId: warehouseA,
        code: 'A-01-01',
        name: 'Picking caixa',
        storageType: 'PICKING',
        isDefault: true,
      },
    });
    expect(location.statusCode).toBe(201);
    expect(location.json()).toMatchObject({
      code: 'A-01-01',
      storageType: 'PICKING',
      occupancyMode: 'SHARED',
      empty: true,
    });

    const locatedProduct = await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      headers: { authorization: `Bearer ${token}` },
      payload: { sku: 'LOC-HOME-1', name: 'Located Item', price: 6, storageType: 'PICKING' },
    });
    const locatedId = locatedProduct.json().id as string;
    await app.inject({
      method: 'POST',
      url: '/api/v1/inventory/movements',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        warehouseId: warehouseA,
        productId: locatedId,
        type: 'RECEIPT',
        quantity: 5,
        idempotencyKey: 'ops-location-receipt-0001',
        reason: 'Putaway',
      },
    });
    const stock = await app.inject({
      method: 'GET',
      url: '/api/v1/inventory/stock',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(
      stock.json().find((row: { productId: string }) => row.productId === locatedId),
    ).toMatchObject({
      locationCode: 'A-01-01',
      storageType: 'PICKING',
    });

    const exclusive = await app.inject({
      method: 'POST',
      url: '/api/v1/inventory/locations',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        warehouseId: warehouseA,
        code: 'B-01-01',
        name: 'Prateleira exclusiva',
        storageType: 'GENERAL',
        occupancyMode: 'EXCLUSIVE',
        aisle: 'B',
        rack: '01',
        shelf: '01',
      },
    });
    expect(exclusive.statusCode).toBe(201);
    expect(exclusive.json()).toMatchObject({ occupancyMode: 'EXCLUSIVE', empty: true });
    const exclusiveId = exclusive.json().id as string;
    const exclusiveProduct = await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      headers: { authorization: `Bearer ${token}` },
      payload: { sku: 'EX-HOME-1', name: 'Exclusive Item', price: 4 },
    });
    const exclusiveProductId = exclusiveProduct.json().id as string;
    await app.inject({
      method: 'POST',
      url: '/api/v1/inventory/movements',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        warehouseId: warehouseA,
        productId: exclusiveProductId,
        locationId: exclusiveId,
        type: 'RECEIPT',
        quantity: 2,
        idempotencyKey: 'ops-exclusive-receipt-0001',
        reason: 'Occupy exclusive bin',
      },
    });
    const otherExclusive = await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      headers: { authorization: `Bearer ${token}` },
      payload: { sku: 'EX-HOME-2', name: 'Other Exclusive Item', price: 4 },
    });
    const blockedExclusive = await app.inject({
      method: 'POST',
      url: '/api/v1/inventory/movements',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        warehouseId: warehouseA,
        productId: otherExclusive.json().id,
        locationId: exclusiveId,
        type: 'RECEIPT',
        quantity: 1,
        idempotencyKey: 'ops-exclusive-blocked-0001',
        reason: 'Should not mix',
      },
    });
    expect(blockedExclusive.statusCode).toBe(409);

    const shared = await app.inject({
      method: 'POST',
      url: '/api/v1/inventory/locations',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        warehouseId: warehouseA,
        code: 'C-01-01',
        name: 'Prateleira compartilhada',
        storageType: 'GENERAL',
        occupancyMode: 'SHARED',
        capacityQuantity: 5,
      },
    });
    const sharedId = shared.json().id as string;
    const mixA = await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      headers: { authorization: `Bearer ${token}` },
      payload: { sku: 'MIX-A-1', name: 'Mix A', price: 3 },
    });
    const mixB = await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      headers: { authorization: `Bearer ${token}` },
      payload: { sku: 'MIX-B-1', name: 'Mix B', price: 3 },
    });
    await app.inject({
      method: 'POST',
      url: '/api/v1/inventory/movements',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        warehouseId: warehouseA,
        productId: mixA.json().id,
        locationId: sharedId,
        type: 'RECEIPT',
        quantity: 4,
        idempotencyKey: 'ops-shared-mix-a-0001',
        reason: 'Fill shared shelf',
      },
    });
    const overflow = await app.inject({
      method: 'POST',
      url: '/api/v1/inventory/movements',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        warehouseId: warehouseA,
        productId: mixB.json().id,
        locationId: sharedId,
        type: 'RECEIPT',
        quantity: 2,
        idempotencyKey: 'ops-shared-overflow-0001',
        reason: 'No space',
      },
    });
    expect(overflow.statusCode).toBe(409);
    const mixed = await app.inject({
      method: 'POST',
      url: '/api/v1/inventory/movements',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        warehouseId: warehouseA,
        productId: mixB.json().id,
        locationId: sharedId,
        type: 'RECEIPT',
        quantity: 1,
        idempotencyKey: 'ops-shared-mix-b-0001',
        reason: 'Use remaining space',
      },
    });
    expect(mixed.statusCode).toBe(201);
    const locationsAfter = await app.inject({
      method: 'GET',
      url: '/api/v1/inventory/locations',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(locationsAfter.json().find((row: { id: string }) => row.id === sharedId)).toMatchObject({
      occupancyMode: 'SHARED',
      occupiedQuantity: 5,
      occupantCount: 2,
      empty: false,
    });
    expect(
      locationsAfter.json().find((row: { id: string }) => row.id === exclusiveId),
    ).toMatchObject({
      occupancyMode: 'EXCLUSIVE',
      empty: false,
      occupantCount: 1,
    });

    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <nfeProc xmlns="http://www.portalfiscal.inf.br/nfe">
        <NFe>
          <infNFe Id="NFe35200112345678000199550010000000011234567890">
            <ide><nNF>88</nNF><serie>1</serie><dhEmi>2026-09-08T10:00:00-03:00</dhEmi></ide>
            <emit><CNPJ>22333444000181</CNPJ><xNome>Fornecedor NF-e</xNome></emit>
            <det nItem="1">
              <prod>
                <cProd>NFE-REF-1</cProd>
                <cEAN>SEM GTIN</cEAN>
                <xProd>Item importado</xProd>
                <NCM>12345678</NCM>
                <uCom>UN</uCom>
                <qCom>3.0000</qCom>
                <vUnCom>4.0000</vUnCom>
                <vProd>12.00</vProd>
              </prod>
            </det>
          </infNFe>
        </NFe>
      </nfeProc>`;
    const preview = await app.inject({
      method: 'POST',
      url: '/api/v1/purchases/nfe/preview',
      headers: { authorization: `Bearer ${token}` },
      payload: { xml },
    });
    expect(preview.statusCode).toBe(201);
    expect(preview.json()).toMatchObject({
      accessKey: '35200112345678000199550010000000011234567890',
      unmatchedCount: 1,
      supplier: { document: '22333444000181', matched: false },
    });
    const imported = await app.inject({
      method: 'POST',
      url: '/api/v1/purchases/nfe/import',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        xml,
        warehouseId: warehouseA,
        idempotencyKey: 'ops-nfe-import-0001',
        createMissingSupplier: true,
        createMissingProducts: true,
      },
    });
    expect(imported.statusCode).toBe(201);
    expect(imported.json()).toMatchObject({
      status: 'DRAFT',
      nfeNumber: '88',
      nfeAccessKey: '35200112345678000199550010000000011234567890',
    });
    expect(imported.json().items).toEqual([
      expect.objectContaining({ sku: 'NFE-REF-1', quantity: 3, unitCost: 4 }),
    ]);
  });

  it('updates an existing SKU from the NF-e and adds the invoice quantity to stock', async () => {
    const token = (await login('a@example.com', 'tenant-a')).json().accessToken as string;
    const existing = await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        sku: 'NFE-EXISTE',
        name: 'Nome antigo',
        price: 20,
        costPrice: 1,
        trackStock: true,
      },
    });
    expect(existing.statusCode).toBe(201);
    const existingId = existing.json().id as string;
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <nfeProc xmlns="http://www.portalfiscal.inf.br/nfe">
        <NFe>
          <infNFe Id="NFe35200112345678000199550010000000991234567890">
            <ide><nNF>99</nNF><serie>1</serie><dhEmi>2026-09-08T10:00:00-03:00</dhEmi></ide>
            <emit><CNPJ>22333444000181</CNPJ><xNome>Fornecedor NF-e</xNome></emit>
            <det nItem="1">
              <prod>
                <cProd>NFE-EXISTE</cProd>
                <cEAN>7891234567895</cEAN>
                <xProd>Nome da nota</xProd>
                <NCM>87654321</NCM>
                <uCom>CX</uCom>
                <qCom>2.0000</qCom>
                <vUnCom>7.5000</vUnCom>
                <vProd>15.00</vProd>
              </prod>
            </det>
            <det nItem="2">
              <prod>
                <cProd>NFE-NOVO</cProd>
                <cEAN>SEM GTIN</cEAN>
                <xProd>Produto novo da nota</xProd>
                <NCM>12345678</NCM>
                <uCom>UN</uCom>
                <qCom>4.0000</qCom>
                <vUnCom>3.0000</vUnCom>
                <vProd>12.00</vProd>
              </prod>
            </det>
          </infNFe>
        </NFe>
      </nfeProc>`;
    const preview = await app.inject({
      method: 'POST',
      url: '/api/v1/purchases/nfe/preview',
      headers: { authorization: `Bearer ${token}` },
      payload: { xml },
    });
    expect(preview.statusCode).toBe(201);
    expect(preview.json().items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ sku: 'NFE-EXISTE', match: 'SKU', productId: existingId }),
        expect.objectContaining({ sku: 'NFE-NOVO', match: 'NONE', productId: null }),
      ]),
    );
    const imported = await app.inject({
      method: 'POST',
      url: '/api/v1/purchases/nfe/import',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        xml,
        warehouseId: warehouseA,
        idempotencyKey: 'ops-nfe-update-sku-0001',
        createMissingSupplier: true,
        createMissingProducts: true,
        updateExistingBySku: true,
      },
    });
    expect(imported.statusCode).toBe(201);
    expect(imported.json()).toMatchObject({ status: 'RECEIVED' });

    const db = app.get(DatabaseService).db;
    const [updated] = await db
      .select()
      .from(products)
      .where(eq(products.id, existingId));
    expect(updated).toMatchObject({
      name: 'Nome da nota',
      unit: 'CX',
      ncm: '87654321',
      barcode: '7891234567895',
    });
    expect(Number(updated?.price)).toBe(20);
    expect(Number(updated?.costPrice)).toBe(7.5);
    const [created] = await db
      .select()
      .from(products)
      .where(and(eq(products.organizationId, organizationA), eq(products.sku, 'NFE-NOVO')));
    expect(created?.name).toBe('Produto novo da nota');
    const existingBalance = await db.query.stockBalances.findFirst({
      where: and(eq(stockBalances.warehouseId, warehouseA), eq(stockBalances.productId, existingId)),
    });
    const createdBalance = await db.query.stockBalances.findFirst({
      where: and(
        eq(stockBalances.warehouseId, warehouseA),
        eq(stockBalances.productId, created!.id),
      ),
    });
    expect(Number(existingBalance?.quantity)).toBe(2);
    expect(Number(createdBalance?.quantity)).toBe(4);
  });

  it('blocks sales for inactive customers and over-limit credit', async () => {
    const token = (await login('a@example.com', 'tenant-a')).json().accessToken as string;
    const product = await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      headers: { authorization: `Bearer ${token}` },
      payload: { sku: 'P-CREDIT-1', name: 'Credit Product', price: 80, trackStock: false },
    });
    expect(product.statusCode).toBe(201);
    const productId = product.json().id as string;

    const blocked = await app.inject({
      method: 'POST',
      url: '/api/v1/customers',
      headers: { authorization: `Bearer ${token}` },
      payload: { name: 'Blocked Buyer', status: 'BLOCKED', creditLimit: 1000 },
    });
    expect(blocked.statusCode).toBe(201);
    const blockedSale = await app.inject({
      method: 'POST',
      url: '/api/v1/sales/orders',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        warehouseId: warehouseA,
        customerId: blocked.json().id,
        idempotencyKey: 'credit-blocked-customer-0001',
        items: [{ productId, quantity: 1 }],
      },
    });
    expect(blockedSale.statusCode).toBe(409);
    expect(blockedSale.json()).toMatchObject({ code: 'CUSTOMER_BLOCKED' });

    const limited = await app.inject({
      method: 'POST',
      url: '/api/v1/customers',
      headers: { authorization: `Bearer ${token}` },
      payload: { name: 'Limited Buyer', creditLimit: 100 },
    });
    expect(limited.statusCode).toBe(201);
    const customerId = limited.json().id as string;

    const firstDraft = await app.inject({
      method: 'POST',
      url: '/api/v1/sales/orders',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        warehouseId: warehouseA,
        customerId,
        idempotencyKey: 'credit-limit-draft-a',
        items: [{ productId, quantity: 1 }],
      },
    });
    const secondDraft = await app.inject({
      method: 'POST',
      url: '/api/v1/sales/orders',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        warehouseId: warehouseA,
        customerId,
        idempotencyKey: 'credit-limit-draft-b',
        items: [{ productId, quantity: 1 }],
      },
    });
    expect(firstDraft.statusCode).toBe(201);
    expect(secondDraft.statusCode).toBe(201);

    const [firstConfirm, secondConfirm] = await Promise.all([
      confirmSale(token, firstDraft.json().id as string),
      confirmSale(token, secondDraft.json().id as string),
    ]);
    const statuses = [firstConfirm.statusCode, secondConfirm.statusCode].sort();
    expect(statuses).toEqual([200, 409]);
    const blockedConfirm = [firstConfirm, secondConfirm].find(
      (response) => response.statusCode === 409,
    );
    expect(blockedConfirm?.json()).toMatchObject({ code: 'CREDIT_BLOCKED' });

    const afterLimit = await app.inject({
      method: 'PATCH',
      url: `/api/v1/customers/${customerId}`,
      headers: { authorization: `Bearer ${token}` },
      payload: { status: 'BLOCKED' },
    });
    expect(afterLimit.statusCode).toBe(200);

    const leftoverDraft = [firstConfirm, secondConfirm].find(
      (response) => response.statusCode === 409,
    );
    const leftoverId =
      leftoverDraft === firstConfirm ? firstDraft.json().id : secondDraft.json().id;
    const confirmBlockedCustomer = await app.inject({
      method: 'POST',
      url: `/api/v1/sales/orders/${leftoverId}/confirm`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(confirmBlockedCustomer.statusCode).toBe(409);
    expect(confirmBlockedCustomer.json()).toMatchObject({ code: 'CUSTOMER_BLOCKED' });
  });

  it('requires admin authorization for discounts above the product cap', async () => {
    const token = (await login('a@example.com', 'tenant-a')).json().accessToken as string;
    const memberToken = (await login('member-a@example.com', 'tenant-a')).json()
      .accessToken as string;
    const product = await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        sku: 'P-DISC-1',
        name: 'Discount Product',
        price: 100,
        minimumPrice: 50,
        maxDiscountPercent: 0,
        trackStock: false,
      },
    });
    expect(product.statusCode).toBe(201);
    const productId = product.json().id as string;

    const memberSale = await app.inject({
      method: 'POST',
      url: '/api/v1/sales/orders',
      headers: { authorization: `Bearer ${memberToken}` },
      payload: {
        warehouseId: warehouseA,
        idempotencyKey: 'discount-member-0001',
        items: [{ productId, quantity: 1, unitPrice: 80 }],
      },
    });
    expect(memberSale.statusCode).toBe(403);
    expect(memberSale.json()).toMatchObject({ code: 'DISCOUNT_UNAUTHORIZED' });

    const adminSale = await app.inject({
      method: 'POST',
      url: '/api/v1/sales/orders',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        warehouseId: warehouseA,
        idempotencyKey: 'discount-admin-0001',
        items: [{ productId, quantity: 1, unitPrice: 80 }],
      },
    });
    expect(adminSale.statusCode).toBe(201);
    expect(adminSale.json()).toMatchObject({ total: 80 });

    const db = app.get(DatabaseService).db;
    const discountAudits = await db
      .select()
      .from(auditEvents)
      .where(
        and(
          eq(auditEvents.entityType, 'sales_order'),
          eq(auditEvents.entityId, adminSale.json().id),
          eq(auditEvents.action, 'sales_order.discount_authorized'),
        ),
      );
    expect(discountAudits).toHaveLength(1);
  });

  it('blocks member stock adjustments, lists audit for admins, and stamps request_id', async () => {
    const token = (await login('a@example.com', 'tenant-a')).json().accessToken as string;
    const memberToken = (await login('member-a@example.com', 'tenant-a')).json()
      .accessToken as string;
    const product = await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      headers: { authorization: `Bearer ${token}` },
      payload: { sku: 'P-ADJUST-1', name: 'Adjust Product', price: 10 },
    });
    expect(product.statusCode).toBe(201);
    const productId = product.json().id as string;

    const memberAdjust = await app.inject({
      method: 'POST',
      url: '/api/v1/inventory/movements',
      headers: { authorization: `Bearer ${memberToken}` },
      payload: {
        warehouseId: warehouseA,
        productId,
        type: 'ADJUSTMENT',
        quantity: 1,
        reason: 'Member adjustment',
        idempotencyKey: 'member-adjust-0001',
      },
    });
    expect(memberAdjust.statusCode).toBe(403);
    expect(memberAdjust.json()).toMatchObject({ code: 'FORBIDDEN' });
    expect(memberAdjust.json().request_id).toEqual(expect.any(String));
    expect(memberAdjust.headers['x-request-id']).toBe(memberAdjust.json().request_id);

    const memberReceipt = await app.inject({
      method: 'POST',
      url: '/api/v1/inventory/movements',
      headers: { authorization: `Bearer ${memberToken}` },
      payload: {
        warehouseId: warehouseA,
        productId,
        type: 'RECEIPT',
        quantity: 2,
        reason: 'Member receipt',
        idempotencyKey: 'member-receipt-0001',
      },
    });
    expect(memberReceipt.statusCode).toBe(201);

    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/api/v1/audit/events',
          headers: { authorization: `Bearer ${memberToken}` },
        })
      ).statusCode,
    ).toBe(403);

    const adminAudit = await app.inject({
      method: 'GET',
      url: '/api/v1/audit/events?limit=10',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(adminAudit.statusCode).toBe(200);
    expect(adminAudit.json().items.length).toBeGreaterThan(0);
    expect(adminAudit.json()).toMatchObject({ limit: 10, offset: 0 });

    const me = await app.inject({
      method: 'GET',
      url: '/api/v1/me',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(me.json().permissions).toEqual(
      expect.arrayContaining(['audit.read', 'inventory.adjust']),
    );
  });

  it('persists an explicit fiscal tax snapshot without changing the sale total', async () => {
    const token = (await login('a@example.com', 'tenant-a')).json().accessToken as string;
    const db = app.get(DatabaseService).db;
    const [owner] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, 'a@example.com'));
    await db
      .update(organizations)
      .set({ document: '11222333000181' })
      .where(eq(organizations.id, organizationA));
    await db
      .update(branches)
      .set({ state: 'SP', city: 'São Paulo' })
      .where(eq(branches.id, branchA));
    const [product] = await db
      .insert(products)
      .values({
        organizationId: organizationA,
        sku: 'FISCAL-SNAPSHOT',
        name: 'Fiscal snapshot product',
        price: '19.9950',
        ncm: '12345678',
        cfopInternal: '5102',
        icmsCst: '00',
        pisCst: '01',
        cofinsCst: '01',
        icmsRate: '18.0000',
        pisRate: '1.6500',
        cofinsRate: '7.6000',
      })
      .returning();
    const [order] = await db
      .insert(salesOrders)
      .values({
        organizationId: organizationA,
        number: 'SO-FISCAL-SNAPSHOT',
        warehouseId: warehouseA,
        branchId: branchA,
        status: 'CONFIRMED',
        channel: 'COUNTER',
        idempotencyKey: 'fiscal-snapshot-order',
        total: '59.9900',
        createdBy: owner!.id,
        confirmedAt: new Date(),
      })
      .returning();
    await db.insert(salesOrderItems).values({
      organizationId: organizationA,
      salesOrderId: order!.id,
      productId: product!.id,
      quantity: '3.0000',
      unitPrice: '19.9950',
      listUnitPrice: '19.9950',
      lineTotal: '59.9900',
    });

    const issued = await app.inject({
      method: 'POST',
      url: '/api/v1/fiscal/documents',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        salesOrderId: order!.id,
        kind: 'NFCE',
        idempotencyKey: 'fiscal-snapshot-document',
      },
    });

    expect(issued.statusCode).toBe(201);
    expect(issued.json()).toMatchObject({
      taxBaseTotal: '59.99',
      icmsTotal: '10.80',
      pisTotal: '0.99',
      cofinsTotal: '4.56',
    });
    const persisted = await db.execute<{
      line_total: string;
      tax_base: string;
      icms_amount: string;
    }>(sql`
      select line_total, tax_base, icms_amount
      from fiscal_document_items
      where fiscal_document_id = ${issued.json().id}
    `);
    expect(persisted.rows[0]).toMatchObject({
      line_total: '59.99',
      tax_base: '59.99',
      icms_amount: '10.80',
    });
    const [unchangedOrder] = await db
      .select({ total: salesOrders.total })
      .from(salesOrders)
      .where(eq(salesOrders.id, order!.id));
    expect(unchangedOrder?.total).toBe('59.9900');
  });

  it('resolves package quantity breaks and stacked discounts in the API preview', async () => {
    const token = (await login('a@example.com', 'tenant-a')).json().accessToken as string;
    const productResponse = await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      headers: { authorization: `Bearer ${token}` },
      payload: { name: 'Package priced product', sku: 'PACKAGE-PRICE', price: 10 },
    });
    expect(productResponse.statusCode).toBe(201);
    const productId = productResponse.json().id as string;
    const listResponse = await app.inject({
      method: 'POST',
      url: '/api/v1/pricing/lists',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        name: 'Package price list',
        code: 'PACKAGE-PRICE-LIST',
        maxDiscountPercent: 20,
        items: [{ productId, price: 10 }],
      },
    });
    expect(listResponse.statusCode).toBe(201);
    const priceListId = listResponse.json().id as string;
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/v1/pricing/lists/${priceListId}/breaks`,
          headers: { authorization: `Bearer ${token}` },
          payload: { productId, minQuantity: 10, price: 8 },
        })
      ).statusCode,
    ).toBe(201);
    const packageResponse = await app.inject({
      method: 'POST',
      url: '/api/v1/product-packages',
      headers: { authorization: `Bearer ${token}` },
      payload: { productId, name: 'Caixa com 4', factor: 4 },
    });
    expect(packageResponse.statusCode).toBe(201);

    const resolved = await app.inject({
      method: 'GET',
      url:
        `/api/v1/pricing/resolve?productId=${productId}` +
        `&priceListId=${priceListId}&quantity=3&packageId=${packageResponse.json()[0].id}` +
        '&itemDiscountPercent=5&orderDiscountPercent=5',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(resolved.statusCode).toBe(200);
    expect(resolved.json()).toMatchObject({
      listUnitPrice: 8,
      unitPrice: 7.22,
      discountPercent: 9.75,
      limited: false,
    });
  });

  describe('WMS operations', () => {
    it('creates picking task, scans items, completes, and ships', async () => {
      const tokenA = (await login('a@example.com', 'tenant-a')).json().accessToken as string;
      const db = app.get(DatabaseService).db;

      const [product] = await db
        .insert(products)
        .values({
          organizationId: organizationA,
          sku: 'WMS-TEST-001',
          barcode: '7891234567890',
          name: 'Test Product for WMS',
          price: '100.00',
        })
        .returning();

      await app.inject({
        method: 'POST',
        url: '/api/v1/inventory/movements',
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          warehouseId: warehouseA,
          productId: product!.id,
          type: 'RECEIPT',
          quantity: 100,
          reason: 'Initial stock for WMS test',
          idempotencyKey: `wms-test-receipt-${Date.now()}`,
        },
      });

      const orderResponse = await app.inject({
        method: 'POST',
        url: '/api/v1/sales/orders',
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          warehouseId: warehouseA,
          items: [{ productId: product!.id, quantity: 10 }],
          idempotencyKey: `wms-test-order-${Date.now()}`,
        },
      });
      expect(orderResponse.statusCode).toBe(201);
      const order = orderResponse.json();

      const confirmResponse = await confirmSale(tokenA, order.id);
      expect(confirmResponse.statusCode).toBe(200);

      const taskResponse = await app.inject({
        method: 'POST',
        url: '/api/v1/wms/picking-tasks',
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          salesOrderId: order.id,
          warehouseId: warehouseA,
        },
      });
      expect(taskResponse.statusCode).toBe(201);
      const task = taskResponse.json();
      expect(task.number).toMatch(/^PT-/);

      const startResponse = await app.inject({
        method: 'POST',
        url: `/api/v1/wms/picking-tasks/${task.id}/start`,
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {},
      });
      expect(startResponse.statusCode).toBe(200);

      const scanResponse = await app.inject({
        method: 'POST',
        url: `/api/v1/wms/picking-tasks/${task.id}/scan`,
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          productId: product!.id,
          scannedCode: '7891234567890',
          quantity: 10,
        },
      });
      expect(scanResponse.statusCode).toBe(200);
      const scan = scanResponse.json();
      expect(scan.pickedQuantity).toBe(10);

      const completeResponse = await app.inject({
        method: 'POST',
        url: `/api/v1/wms/picking-tasks/${task.id}/complete`,
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {},
      });
      expect(completeResponse.statusCode).toBe(200);

      await app.inject({
        method: 'POST',
        url: `/api/v1/wms/picking-tasks/${task.id}/scan-check`,
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          productId: product!.id,
          scannedCode: '7891234567890',
          quantity: 10,
        },
      });
      await app.inject({
        method: 'POST',
        url: `/api/v1/wms/picking-tasks/${task.id}/complete-check`,
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {},
      });

      const shipmentResponse = await app.inject({
        method: 'POST',
        url: '/api/v1/wms/shipments',
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          pickingTaskId: task.id,
          trackingCode: 'WMS-TEST-TRACK-001',
          carrierName: 'Test Carrier',
          idempotencyKey: `wms-test-shipment-${Date.now()}`,
        },
      });
      expect(shipmentResponse.statusCode).toBe(201);
      const shipment = shipmentResponse.json();
      expect(shipment.number).toMatch(/^SH-/);
      expect(shipment.trackingCode).toBe('WMS-TEST-TRACK-001');

      const orderDetailResponse = await app.inject({
        method: 'GET',
        url: `/api/v1/sales/orders/${order.id}`,
        headers: { authorization: `Bearer ${tokenA}` },
      });
      const updatedOrder = orderDetailResponse.json();
      expect(updatedOrder.status).toBe('SHIPPED');

      const balance = await db.query.stockBalances.findFirst({
        where: and(
          eq(stockBalances.warehouseId, warehouseA),
          eq(stockBalances.productId, product!.id),
        ),
      });
      // Após expedição: estoque on-hand reduzido, reserva consumida
      expect(Number(balance!.quantity)).toBe(90);
      expect(Number(balance!.reservedQuantity)).toBe(0);
    });

    it('maintains reserve on confirm, consumes on ship', async () => {
      const tokenA = (await login('a@example.com', 'tenant-a')).json().accessToken as string;
      const db = app.get(DatabaseService).db;

      const [product] = await db
        .insert(products)
        .values({
          organizationId: organizationA,
          sku: 'WMS-RESERVE-001',
          barcode: '7891234567899',
          name: 'Reserve Test Product',
          price: '50.00',
        })
        .returning();

      await app.inject({
        method: 'POST',
        url: '/api/v1/inventory/movements',
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          warehouseId: warehouseA,
          productId: product!.id,
          type: 'RECEIPT',
          quantity: 50,
          reason: 'Initial stock',
          idempotencyKey: `reserve-test-receipt-${Date.now()}`,
        },
      });

      const orderResponse = await app.inject({
        method: 'POST',
        url: '/api/v1/sales/orders',
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          warehouseId: warehouseA,
          items: [{ productId: product!.id, quantity: 15 }],
          idempotencyKey: `reserve-test-order-${Date.now()}`,
        },
      });
      expect(orderResponse.statusCode).toBe(201);
      const order = orderResponse.json();

      // Após create: reserva criada, estoque não consumido
      let balance = await db.query.stockBalances.findFirst({
        where: and(
          eq(stockBalances.warehouseId, warehouseA),
          eq(stockBalances.productId, product!.id),
        ),
      });
      expect(Number(balance!.quantity)).toBe(50);
      expect(Number(balance!.reservedQuantity)).toBe(15);

      const confirmResponse = await confirmSale(tokenA, order.id);
      expect(confirmResponse.statusCode).toBe(200);

      // Após confirm: reserva mantida, estoque NÃO consumido (novo comportamento WMS)
      balance = await db.query.stockBalances.findFirst({
        where: and(
          eq(stockBalances.warehouseId, warehouseA),
          eq(stockBalances.productId, product!.id),
        ),
      });
      expect(Number(balance!.quantity)).toBe(50);
      expect(Number(balance!.reservedQuantity)).toBe(15);

      // Criar e completar picking task
      const taskResponse = await app.inject({
        method: 'POST',
        url: '/api/v1/wms/picking-tasks',
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          salesOrderId: order.id,
          warehouseId: warehouseA,
        },
      });
      const task = taskResponse.json();

      await app.inject({
        method: 'POST',
        url: `/api/v1/wms/picking-tasks/${task.id}/start`,
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {},
      });

      await app.inject({
        method: 'POST',
        url: `/api/v1/wms/picking-tasks/${task.id}/scan`,
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          productId: product!.id,
          scannedCode: '7891234567899',
          quantity: 15,
        },
      });

      await app.inject({
        method: 'POST',
        url: `/api/v1/wms/picking-tasks/${task.id}/complete`,
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {},
      });

      await app.inject({
        method: 'POST',
        url: `/api/v1/wms/picking-tasks/${task.id}/scan-check`,
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          productId: product!.id,
          scannedCode: '7891234567899',
          quantity: 15,
        },
      });
      await app.inject({
        method: 'POST',
        url: `/api/v1/wms/picking-tasks/${task.id}/complete-check`,
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {},
      });

      // Criar expedição: aqui o estoque é consumido
      const shipmentResponse = await app.inject({
        method: 'POST',
        url: '/api/v1/wms/shipments',
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          pickingTaskId: task.id,
          trackingCode: `TRACK-${Date.now()}`,
          carrierName: 'Test Carrier',
          idempotencyKey: `reserve-test-shipment-${Date.now()}`,
        },
      });
      expect(shipmentResponse.statusCode).toBe(201);

      // Após expedição: estoque consumido, reserva zerada
      balance = await db.query.stockBalances.findFirst({
        where: and(
          eq(stockBalances.warehouseId, warehouseA),
          eq(stockBalances.productId, product!.id),
        ),
      });
      expect(Number(balance!.quantity)).toBe(35); // 50 - 15
      expect(Number(balance!.reservedQuantity)).toBe(0);
    });

    it('rejects scan with mismatched code', async () => {
      const tokenA = (await login('a@example.com', 'tenant-a')).json().accessToken as string;
      const db = app.get(DatabaseService).db;

      const [product] = await db
        .insert(products)
        .values({
          organizationId: organizationA,
          sku: 'WMS-TEST-002',
          barcode: '7891234567891',
          name: 'Test Product 2',
          price: '50.00',
        })
        .returning();

      await app.inject({
        method: 'POST',
        url: '/api/v1/inventory/movements',
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          warehouseId: warehouseA,
          productId: product!.id,
          type: 'RECEIPT',
          quantity: 50,
          reason: 'Initial stock',
          idempotencyKey: `wms-test-2-receipt-${Date.now()}`,
        },
      });

      const orderResponse = await app.inject({
        method: 'POST',
        url: '/api/v1/sales/orders',
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          warehouseId: warehouseA,
          items: [{ productId: product!.id, quantity: 5 }],
          idempotencyKey: `wms-test-2-order-${Date.now()}`,
        },
      });
      const order = orderResponse.json();

      await confirmSale(tokenA, order.id);

      const taskResponse = await app.inject({
        method: 'POST',
        url: '/api/v1/wms/picking-tasks',
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          salesOrderId: order.id,
          warehouseId: warehouseA,
        },
      });
      const task = taskResponse.json();

      await app.inject({
        method: 'POST',
        url: `/api/v1/wms/picking-tasks/${task.id}/start`,
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {},
      });

      const scanResponse = await app.inject({
        method: 'POST',
        url: `/api/v1/wms/picking-tasks/${task.id}/scan`,
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          productId: product!.id,
          scannedCode: 'WRONG-CODE',
          quantity: 5,
        },
      });
      expect(scanResponse.statusCode).toBe(409);
      expect(scanResponse.json().code).toBe('SCAN_MISMATCH');
    });

    it('isolates picking tasks by organization', async () => {
      const tokenA = (await login('a@example.com', 'tenant-a')).json().accessToken as string;
      const tokenB = (await login('b@example.com', 'tenant-b')).json().accessToken as string;

      const tasksA = await app.inject({
        method: 'GET',
        url: '/api/v1/wms/picking-tasks',
        headers: { authorization: `Bearer ${tokenA}` },
      });
      const tasksB = await app.inject({
        method: 'GET',
        url: '/api/v1/wms/picking-tasks',
        headers: { authorization: `Bearer ${tokenB}` },
      });

      expect(tasksA.json().length).toBeGreaterThan(0);
      expect(tasksB.json()).toEqual([]);
    });

    it('auto-creates picking task on confirm and prevents duplicates', async () => {
      const tokenA = (await login('a@example.com', 'tenant-a')).json().accessToken as string;
      const db = app.get(DatabaseService).db;

      const [product] = await db
        .insert(products)
        .values({
          organizationId: organizationA,
          sku: `WMS-AUTO-${Date.now()}`,
          barcode: `789${Date.now()}`,
          name: 'Auto Task Product',
          price: '75.00',
        })
        .returning();

      await app.inject({
        method: 'POST',
        url: '/api/v1/inventory/movements',
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          warehouseId: warehouseA,
          productId: product!.id,
          type: 'RECEIPT',
          quantity: 100,
          reason: 'Initial stock',
          idempotencyKey: `auto-task-receipt-${Date.now()}`,
        },
      });

      const orderResponse = await app.inject({
        method: 'POST',
        url: '/api/v1/sales/orders',
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          warehouseId: warehouseA,
          items: [{ productId: product!.id, quantity: 20 }],
          idempotencyKey: `auto-task-order-${Date.now()}`,
        },
      });
      expect(orderResponse.statusCode).toBe(201);
      const order = orderResponse.json();
      expect(order.reserved).toBe(true);

      const tasksBeforeConfirm = await app.inject({
        method: 'GET',
        url: '/api/v1/wms/picking-tasks',
        headers: { authorization: `Bearer ${tokenA}` },
      });
      const taskCountBefore = tasksBeforeConfirm.json().length;

      const confirmResponse = await confirmSale(tokenA, order.id);
      expect(confirmResponse.statusCode).toBe(200);
      const confirmedOrder = confirmResponse.json();
      expect(confirmedOrder.status).toBe('PICKING');

      const tasksAfterConfirm = await app.inject({
        method: 'GET',
        url: '/api/v1/wms/picking-tasks',
        headers: { authorization: `Bearer ${tokenA}` },
      });
      const taskCountAfter = tasksAfterConfirm.json().length;
      expect(taskCountAfter).toBe(taskCountBefore + 1);

      const autoCreatedTask = tasksAfterConfirm
        .json()
        .find((t: { salesOrderId: string }) => t.salesOrderId === order.id);
      expect(autoCreatedTask).toBeDefined();
      expect(autoCreatedTask.status).toBe('PENDING');
      expect(autoCreatedTask.warehouseId).toBe(warehouseA);

      const secondConfirmResponse = await confirmSale(tokenA, order.id);
      expect(secondConfirmResponse.statusCode).toBe(200);
      expect(secondConfirmResponse.json().idempotent).toBe(true);

      const tasksAfterSecondConfirm = await app.inject({
        method: 'GET',
        url: '/api/v1/wms/picking-tasks',
        headers: { authorization: `Bearer ${tokenA}` },
      });
      expect(tasksAfterSecondConfirm.json().length).toBe(taskCountAfter);

      const tasksForOrder = tasksAfterSecondConfirm
        .json()
        .filter((t: { salesOrderId: string }) => t.salesOrderId === order.id);
      expect(tasksForOrder).toHaveLength(1);
    });

    it('makes shipment creation idempotent on retry', async () => {
      const tokenA = (await login('a@example.com', 'tenant-a')).json().accessToken as string;
      const db = app.get(DatabaseService).db;

      const [product] = await db
        .insert(products)
        .values({
          organizationId: organizationA,
          sku: `WMS-IDEM-${Date.now()}`,
          barcode: `788${Date.now()}`,
          name: 'Idempotent Ship Product',
          price: '60.00',
        })
        .returning();

      await app.inject({
        method: 'POST',
        url: '/api/v1/inventory/movements',
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          warehouseId: warehouseA,
          productId: product!.id,
          type: 'RECEIPT',
          quantity: 100,
          reason: 'Initial stock',
          idempotencyKey: `idem-ship-receipt-${Date.now()}`,
        },
      });

      const orderResponse = await app.inject({
        method: 'POST',
        url: '/api/v1/sales/orders',
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          warehouseId: warehouseA,
          items: [{ productId: product!.id, quantity: 25 }],
          idempotencyKey: `idem-ship-order-${Date.now()}`,
        },
      });
      const order = orderResponse.json();

      await confirmSale(tokenA, order.id);

      const tasksResponse = await app.inject({
        method: 'GET',
        url: '/api/v1/wms/picking-tasks',
        headers: { authorization: `Bearer ${tokenA}` },
      });
      const task = tasksResponse
        .json()
        .find((t: { salesOrderId: string }) => t.salesOrderId === order.id);

      await app.inject({
        method: 'POST',
        url: `/api/v1/wms/picking-tasks/${task.id}/start`,
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {},
      });

      await app.inject({
        method: 'POST',
        url: `/api/v1/wms/picking-tasks/${task.id}/scan`,
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          productId: product!.id,
          scannedCode: product!.sku,
          quantity: 25,
        },
      });

      await app.inject({
        method: 'POST',
        url: `/api/v1/wms/picking-tasks/${task.id}/complete`,
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {},
      });

      await app.inject({
        method: 'POST',
        url: `/api/v1/wms/picking-tasks/${task.id}/scan-check`,
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          productId: product!.id,
          scannedCode: product!.sku,
          quantity: 25,
        },
      });
      await app.inject({
        method: 'POST',
        url: `/api/v1/wms/picking-tasks/${task.id}/complete-check`,
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {},
      });

      const firstShipment = await app.inject({
        method: 'POST',
        url: '/api/v1/wms/shipments',
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          pickingTaskId: task.id,
          trackingCode: `IDEM-TRACK-${Date.now()}`,
          carrierName: 'Test Carrier',
          idempotencyKey: `idem-ship-${Date.now()}`,
        },
      });
      expect(firstShipment.statusCode).toBe(201);
      const firstShipmentData = firstShipment.json();
      expect(firstShipmentData.idempotent).toBe(false);
      expect(firstShipmentData.number).toMatch(/^SH-/);

      const secondShipment = await app.inject({
        method: 'POST',
        url: '/api/v1/wms/shipments',
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          pickingTaskId: task.id,
          trackingCode: 'DIFFERENT-TRACKING',
          carrierName: 'Different Carrier',
          idempotencyKey: `different-key-${Date.now()}`,
        },
      });
      expect(secondShipment.statusCode).toBe(201);
      const secondShipmentData = secondShipment.json();
      expect(secondShipmentData.idempotent).toBe(true);
      expect(secondShipmentData.id).toBe(firstShipmentData.id);
      expect(secondShipmentData.number).toBe(firstShipmentData.number);
      expect(secondShipmentData.trackingCode).toBe(firstShipmentData.trackingCode);

      const balance = await db.query.stockBalances.findFirst({
        where: and(
          eq(stockBalances.warehouseId, warehouseA),
          eq(stockBalances.productId, product!.id),
        ),
      });
      expect(Number(balance!.quantity)).toBe(75);
      expect(Number(balance!.reservedQuantity)).toBe(0);
    });

    it('blocks complete without any picked items', async () => {
      const tokenA = (await login('a@example.com', 'tenant-a')).json().accessToken as string;
      const db = app.get(DatabaseService).db;

      const [product] = await db
        .insert(products)
        .values({
          organizationId: organizationA,
          sku: `WMS-NOPICK-${Date.now()}`,
          barcode: `777${Date.now()}`,
          name: 'No Pick Test Product',
          price: '45.00',
        })
        .returning();

      await app.inject({
        method: 'POST',
        url: '/api/v1/inventory/movements',
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          warehouseId: warehouseA,
          productId: product!.id,
          type: 'RECEIPT',
          quantity: 50,
          reason: 'Initial stock',
          idempotencyKey: `nopick-receipt-${Date.now()}`,
        },
      });

      const orderResponse = await app.inject({
        method: 'POST',
        url: '/api/v1/sales/orders',
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          warehouseId: warehouseA,
          items: [{ productId: product!.id, quantity: 10 }],
          idempotencyKey: `nopick-order-${Date.now()}`,
        },
      });
      const order = orderResponse.json();

      await confirmSale(tokenA, order.id);

      const tasksResponse = await app.inject({
        method: 'GET',
        url: '/api/v1/wms/picking-tasks',
        headers: { authorization: `Bearer ${tokenA}` },
      });
      const task = tasksResponse
        .json()
        .find((t: { salesOrderId: string }) => t.salesOrderId === order.id);

      await app.inject({
        method: 'POST',
        url: `/api/v1/wms/picking-tasks/${task.id}/start`,
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {},
      });

      const completeResponse = await app.inject({
        method: 'POST',
        url: `/api/v1/wms/picking-tasks/${task.id}/complete`,
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {},
      });

      expect(completeResponse.statusCode).toBe(409);
      expect(completeResponse.json().code).toBe('NOTHING_PICKED');
    });

    it('blocks shipment without picked items', async () => {
      const tokenA = (await login('a@example.com', 'tenant-a')).json().accessToken as string;
      const db = app.get(DatabaseService).db;

      const [product] = await db
        .insert(products)
        .values({
          organizationId: organizationA,
          sku: `WMS-NOSHIP-${Date.now()}`,
          barcode: `766${Date.now()}`,
          name: 'No Ship Test Product',
          price: '55.00',
        })
        .returning();

      await app.inject({
        method: 'POST',
        url: '/api/v1/inventory/movements',
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          warehouseId: warehouseA,
          productId: product!.id,
          type: 'RECEIPT',
          quantity: 50,
          reason: 'Initial stock',
          idempotencyKey: `noship-receipt-${Date.now()}`,
        },
      });

      const orderResponse = await app.inject({
        method: 'POST',
        url: '/api/v1/sales/orders',
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          warehouseId: warehouseA,
          items: [{ productId: product!.id, quantity: 10 }],
          idempotencyKey: `noship-order-${Date.now()}`,
        },
      });
      const order = orderResponse.json();

      await confirmSale(tokenA, order.id);

      const tasksResponse = await app.inject({
        method: 'GET',
        url: '/api/v1/wms/picking-tasks',
        headers: { authorization: `Bearer ${tokenA}` },
      });
      const task = tasksResponse
        .json()
        .find((t: { salesOrderId: string }) => t.salesOrderId === order.id);

      await app.inject({
        method: 'POST',
        url: `/api/v1/wms/picking-tasks/${task.id}/start`,
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {},
      });

      // Forçar status COMPLETED sem separar itens (bypass da validação normal)
      await db
        .update(pickingTasks)
        .set({ status: 'COMPLETED', completedAt: new Date() })
        .where(eq(pickingTasks.id, task.id));

      const shipmentResponse = await app.inject({
        method: 'POST',
        url: '/api/v1/wms/shipments',
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          pickingTaskId: task.id,
          trackingCode: `NOSHIP-${Date.now()}`,
          carrierName: 'Test Carrier',
          idempotencyKey: `noship-${Date.now()}`,
        },
      });

      expect(shipmentResponse.statusCode).toBe(409);
      expect(shipmentResponse.json().code).toBe('NOTHING_PICKED');
    });

    it('requires conference with exact match before shipment', async () => {
      const tokenA = (await login('a@example.com', 'tenant-a')).json().accessToken as string;
      const db = app.get(DatabaseService).db;

      const [product] = await db
        .insert(products)
        .values({
          organizationId: organizationA,
          sku: `WMS-CONF-${Date.now()}`,
          barcode: `789CONF${Date.now()}`,
          name: 'Conference Test Product',
          price: '100.00',
        })
        .returning();

      await app.inject({
        method: 'POST',
        url: '/api/v1/inventory/movements',
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          warehouseId: warehouseA,
          productId: product!.id,
          type: 'RECEIPT',
          quantity: 100,
          reason: 'Initial stock for conference test',
          idempotencyKey: `conf-test-receipt-${Date.now()}`,
        },
      });

      const orderResponse = await app.inject({
        method: 'POST',
        url: '/api/v1/sales/orders',
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          warehouseId: warehouseA,
          items: [{ productId: product!.id, quantity: 10 }],
          idempotencyKey: `conf-test-order-${Date.now()}`,
        },
      });
      const order = orderResponse.json();

      await confirmSale(tokenA, order.id);

      const taskResponse = await app.inject({
        method: 'POST',
        url: '/api/v1/wms/picking-tasks',
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          salesOrderId: order.id,
          warehouseId: warehouseA,
        },
      });
      const task = taskResponse.json();

      await app.inject({
        method: 'POST',
        url: `/api/v1/wms/picking-tasks/${task.id}/start`,
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {},
      });

      await app.inject({
        method: 'POST',
        url: `/api/v1/wms/picking-tasks/${task.id}/scan`,
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          productId: product!.id,
          scannedCode: product!.barcode!,
          quantity: 10,
        },
      });

      const completePickingResponse = await app.inject({
        method: 'POST',
        url: `/api/v1/wms/picking-tasks/${task.id}/complete`,
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {},
      });
      expect(completePickingResponse.statusCode).toBe(200);

      // Cannot ship without conference
      const earlyShipResponse = await app.inject({
        method: 'POST',
        url: '/api/v1/wms/shipments',
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          pickingTaskId: task.id,
          idempotencyKey: `conf-early-ship-${Date.now()}`,
        },
      });
      expect(earlyShipResponse.statusCode).toBe(409);

      // Scan-check matching the picked quantity
      const scanCheckResponse = await app.inject({
        method: 'POST',
        url: `/api/v1/wms/picking-tasks/${task.id}/scan-check`,
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          productId: product!.id,
          scannedCode: product!.barcode!,
          quantity: 10,
        },
      });
      expect(scanCheckResponse.statusCode).toBe(200);

      // Complete conference
      const completeCheckResponse = await app.inject({
        method: 'POST',
        url: `/api/v1/wms/picking-tasks/${task.id}/complete-check`,
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {},
      });
      expect(completeCheckResponse.statusCode).toBe(200);

      // Now shipment should succeed
      const shipResponse = await app.inject({
        method: 'POST',
        url: '/api/v1/wms/shipments',
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          pickingTaskId: task.id,
          idempotencyKey: `conf-test-ship-${Date.now()}`,
        },
      });
      expect(shipResponse.statusCode).toBe(201);
    });

    it('rejects scan-check when checked quantity exceeds picked', async () => {
      const tokenA = (await login('a@example.com', 'tenant-a')).json().accessToken as string;
      const db = app.get(DatabaseService).db;

      const [product] = await db
        .insert(products)
        .values({
          organizationId: organizationA,
          sku: `WMS-EXCESS-${Date.now()}`,
          barcode: `789EXCESS${Date.now()}`,
          name: 'Excess Conference Product',
          price: '50.00',
        })
        .returning();

      await app.inject({
        method: 'POST',
        url: '/api/v1/inventory/movements',
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          warehouseId: warehouseA,
          productId: product!.id,
          type: 'RECEIPT',
          quantity: 100,
          reason: 'Initial stock',
          idempotencyKey: `excess-test-receipt-${Date.now()}`,
        },
      });

      const orderResponse = await app.inject({
        method: 'POST',
        url: '/api/v1/sales/orders',
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          warehouseId: warehouseA,
          items: [{ productId: product!.id, quantity: 5 }],
          idempotencyKey: `excess-test-order-${Date.now()}`,
        },
      });
      const order = orderResponse.json();

      await confirmSale(tokenA, order.id);

      const taskResponse = await app.inject({
        method: 'POST',
        url: '/api/v1/wms/picking-tasks',
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          salesOrderId: order.id,
          warehouseId: warehouseA,
        },
      });
      const task = taskResponse.json();

      await app.inject({
        method: 'POST',
        url: `/api/v1/wms/picking-tasks/${task.id}/start`,
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {},
      });

      // Pick 5 units
      await app.inject({
        method: 'POST',
        url: `/api/v1/wms/picking-tasks/${task.id}/scan`,
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          productId: product!.id,
          scannedCode: product!.barcode!,
          quantity: 5,
        },
      });

      await app.inject({
        method: 'POST',
        url: `/api/v1/wms/picking-tasks/${task.id}/complete`,
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {},
      });

      // Try to check 6 units (excess)
      const excessCheckResponse = await app.inject({
        method: 'POST',
        url: `/api/v1/wms/picking-tasks/${task.id}/scan-check`,
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          productId: product!.id,
          scannedCode: product!.barcode!,
          quantity: 6,
        },
      });
      expect(excessCheckResponse.statusCode).toBe(409);
      expect(excessCheckResponse.json().code).toBe('CONFERENCE_EXCESS');
    });

    it('blocks complete-check when checked < picked (shortage)', async () => {
      const tokenA = (await login('a@example.com', 'tenant-a')).json().accessToken as string;
      const db = app.get(DatabaseService).db;

      const [product] = await db
        .insert(products)
        .values({
          organizationId: organizationA,
          sku: `WMS-SHORT-${Date.now()}`,
          barcode: `789SHORT${Date.now()}`,
          name: 'Shortage Conference Product',
          price: '50.00',
        })
        .returning();

      await app.inject({
        method: 'POST',
        url: '/api/v1/inventory/movements',
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          warehouseId: warehouseA,
          productId: product!.id,
          type: 'RECEIPT',
          quantity: 100,
          reason: 'Initial stock',
          idempotencyKey: `short-test-receipt-${Date.now()}`,
        },
      });

      const orderResponse = await app.inject({
        method: 'POST',
        url: '/api/v1/sales/orders',
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          warehouseId: warehouseA,
          items: [{ productId: product!.id, quantity: 10 }],
          idempotencyKey: `short-test-order-${Date.now()}`,
        },
      });
      const order = orderResponse.json();

      await confirmSale(tokenA, order.id);

      const taskResponse = await app.inject({
        method: 'POST',
        url: '/api/v1/wms/picking-tasks',
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          salesOrderId: order.id,
          warehouseId: warehouseA,
        },
      });
      const task = taskResponse.json();

      await app.inject({
        method: 'POST',
        url: `/api/v1/wms/picking-tasks/${task.id}/start`,
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {},
      });

      // Pick 10 units
      await app.inject({
        method: 'POST',
        url: `/api/v1/wms/picking-tasks/${task.id}/scan`,
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          productId: product!.id,
          scannedCode: product!.barcode!,
          quantity: 10,
        },
      });

      await app.inject({
        method: 'POST',
        url: `/api/v1/wms/picking-tasks/${task.id}/complete`,
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {},
      });

      // Check only 8 units (shortage)
      await app.inject({
        method: 'POST',
        url: `/api/v1/wms/picking-tasks/${task.id}/scan-check`,
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          productId: product!.id,
          scannedCode: product!.barcode!,
          quantity: 8,
        },
      });

      // Try to complete check with shortage
      const completeCheckResponse = await app.inject({
        method: 'POST',
        url: `/api/v1/wms/picking-tasks/${task.id}/complete-check`,
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {},
      });
      expect(completeCheckResponse.statusCode).toBe(409);
      expect(completeCheckResponse.json().code).toBe('CONFERENCE_SHORTAGE');
    });

    it('blocks complete-check when checked > picked (excess)', async () => {
      const tokenA = (await login('a@example.com', 'tenant-a')).json().accessToken as string;
      const db = app.get(DatabaseService).db;

      const [product] = await db
        .insert(products)
        .values({
          organizationId: organizationA,
          sku: `WMS-CEXCESS-${Date.now()}`,
          barcode: `789CEXCESS${Date.now()}`,
          name: 'Complete Check Excess Product',
          price: '50.00',
        })
        .returning();

      await app.inject({
        method: 'POST',
        url: '/api/v1/inventory/movements',
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          warehouseId: warehouseA,
          productId: product!.id,
          type: 'RECEIPT',
          quantity: 100,
          reason: 'Initial stock',
          idempotencyKey: `cexcess-test-receipt-${Date.now()}`,
        },
      });

      const orderResponse = await app.inject({
        method: 'POST',
        url: '/api/v1/sales/orders',
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          warehouseId: warehouseA,
          items: [{ productId: product!.id, quantity: 8 }],
          idempotencyKey: `cexcess-test-order-${Date.now()}`,
        },
      });
      const order = orderResponse.json();

      await confirmSale(tokenA, order.id);

      const taskResponse = await app.inject({
        method: 'POST',
        url: '/api/v1/wms/picking-tasks',
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          salesOrderId: order.id,
          warehouseId: warehouseA,
        },
      });
      const task = taskResponse.json();

      await app.inject({
        method: 'POST',
        url: `/api/v1/wms/picking-tasks/${task.id}/start`,
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {},
      });

      // Pick 8 units
      await app.inject({
        method: 'POST',
        url: `/api/v1/wms/picking-tasks/${task.id}/scan`,
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {
          productId: product!.id,
          scannedCode: product!.barcode!,
          quantity: 8,
        },
      });

      await app.inject({
        method: 'POST',
        url: `/api/v1/wms/picking-tasks/${task.id}/complete`,
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {},
      });

      // Manually force check 9 (simulating a race or direct DB write)
      await db
        .update(pickingTasks)
        .set({ status: 'COMPLETED' })
        .where(eq(pickingTasks.id, task.id));

      // Manually update checked_quantity to 9 via raw SQL to bypass scan-check validation
      await db.execute(
        sql`UPDATE picking_task_items SET checked_quantity = 9 WHERE picking_task_id = ${task.id}`,
      );

      // Try to complete check with excess
      const completeCheckResponse = await app.inject({
        method: 'POST',
        url: `/api/v1/wms/picking-tasks/${task.id}/complete-check`,
        headers: { authorization: `Bearer ${tokenA}` },
        payload: {},
      });
      expect(completeCheckResponse.statusCode).toBe(409);
      expect(completeCheckResponse.json().code).toBe('CONFERENCE_EXCESS');
    });
  });
});
