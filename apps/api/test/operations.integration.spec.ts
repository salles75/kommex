import { hash } from 'argon2';
import type { StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { NestFastifyApplication } from '@nestjs/platform-fastify';
import { eq } from 'drizzle-orm';

import { createApplication } from '../src/main';
import { resetEnvironmentForTests } from '../src/config/environment';
import { DatabaseService } from '../src/database/database.service';
import {
  branches,
  marketplaceAccounts,
  marketplaceListings,
  marketplaceStockOutbox,
  organizationMemberships,
  organizations,
  salePayments,
  users,
  warehouses,
} from '../src/database/schema';

describe('Kommex cash, payment and marketplace outbox', () => {
  let container: StartedPostgreSqlContainer | undefined;
  let app: NestFastifyApplication;
  let organizationA: string;
  let branchA: string;
  let warehouseA: string;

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
    const [organization] = await db
      .insert(organizations)
      .values({ name: 'Loja A', slug: 'loja-a' })
      .returning();
    organizationA = organization!.id;
    const [user] = await db
      .insert(users)
      .values({ name: 'Owner A', email: 'owner-a@example.com', passwordHash })
      .returning();
    await db.insert(organizationMemberships).values({
      organizationId: organizationA,
      userId: user!.id,
      role: 'OWNER',
    });
    const [branch] = await db
      .insert(branches)
      .values({ organizationId: organizationA, name: 'Matriz' })
      .returning();
    branchA = branch!.id;
    const [warehouse] = await db
      .insert(warehouses)
      .values({ organizationId: organizationA, branchId: branchA, name: 'Loja' })
      .returning();
    warehouseA = warehouse!.id;
  });

  afterAll(async () => {
    await app?.close();
    await container?.stop();
  });

  async function token(): Promise<string> {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: {
        email: 'owner-a@example.com',
        password: 'correct-horse-battery-staple',
        organizationSlug: 'loja-a',
      },
    });
    return response.json().accessToken as string;
  }

  async function authed(method: 'GET' | 'POST', url: string, payload?: Record<string, unknown>) {
    return app.inject({
      method,
      url,
      headers: { authorization: `Bearer ${await token()}` },
      payload,
    });
  }

  it('opens a drawer, blocks a withdrawal above the cash, and closes on the expected amount', async () => {
    const register = await authed('POST', '/api/v1/cash/registers', {
      branchId: branchA,
      warehouseId: warehouseA,
      name: 'Caixa 1',
    });
    expect(register.statusCode).toBe(201);
    const session = await authed('POST', '/api/v1/cash/sessions', {
      registerId: register.json().id,
      openingAmount: 50,
      idempotencyKey: 'cash-open-drawer-0001',
    });
    expect(session.statusCode).toBe(201);
    const sessionId = session.json().id as string;

    expect(
      (
        await authed('POST', `/api/v1/cash/sessions/${sessionId}/movements`, {
          kind: 'SUPPLY',
          amount: 10,
          reason: 'Troco extra',
        })
      ).statusCode,
    ).toBe(200);
    const over = await authed('POST', `/api/v1/cash/sessions/${sessionId}/movements`, {
      kind: 'WITHDRAWAL',
      amount: 61,
      reason: 'Sangria acima',
    });
    expect(over.statusCode).toBe(409);

    const closed = await authed('POST', `/api/v1/cash/sessions/${sessionId}/close`, {
      countedCash: 60,
    });
    expect(closed.statusCode).toBe(200);
    expect(Number(closed.json().expectedCash)).toBe(60);
    expect(Number(closed.json().differenceCash)).toBe(0);
  });

  it('refuses to confirm an order before the cash session records the payment', async () => {
    const accessToken = await token();
    const product = await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      headers: { authorization: `Bearer ${accessToken}` },
      payload: { sku: 'PED-1', name: 'Pedido sem caixa', price: 8 },
    });
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/v1/inventory/movements',
          headers: { authorization: `Bearer ${accessToken}` },
          payload: {
            warehouseId: warehouseA,
            productId: product.json().id,
            type: 'RECEIPT',
            quantity: 5,
            idempotencyKey: 'order-without-drawer-receipt',
            reason: 'Estoque inicial',
          },
        })
      ).statusCode,
    ).toBe(201);
    const order = await app.inject({
      method: 'POST',
      url: '/api/v1/sales/orders',
      headers: { authorization: `Bearer ${accessToken}` },
      payload: {
        warehouseId: warehouseA,
        channel: 'ORDER',
        paymentMode: 'CASH',
        idempotencyKey: 'order-without-drawer-0001',
        items: [{ productId: product.json().id, quantity: 1 }],
      },
    });
    expect(order.statusCode).toBe(201);
    const confirmed = await app.inject({
      method: 'POST',
      url: `/api/v1/sales/orders/${order.json().id}/confirm`,
      headers: { authorization: `Bearer ${accessToken}` },
    });
    expect(confirmed.statusCode).toBe(409);
    expect(confirmed.json()).toMatchObject({ code: 'CASH_SESSION_REQUIRED' });
  });

  it('records a counter payment in the open drawer and keeps the change out of the expected cash', async () => {
    const accessToken = await token();
    const product = await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      headers: { authorization: `Bearer ${accessToken}` },
      payload: { sku: 'PDV-1', name: 'Item de balcão', price: 10 },
    });
    expect(product.statusCode).toBe(201);
    const productId = product.json().id as string;
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/v1/inventory/movements',
          headers: { authorization: `Bearer ${accessToken}` },
          payload: {
            warehouseId: warehouseA,
            productId,
            type: 'RECEIPT',
            quantity: 5,
            idempotencyKey: 'pdv-receipt-0001',
            reason: 'Estoque inicial',
          },
        })
      ).statusCode,
    ).toBe(201);

    const register = await authed('POST', '/api/v1/cash/registers', {
      branchId: branchA,
      warehouseId: warehouseA,
      name: 'Caixa balcão',
    });
    const session = await authed('POST', '/api/v1/cash/sessions', {
      registerId: register.json().id,
      openingAmount: 100,
      idempotencyKey: 'cash-open-counter-0001',
    });
    const sessionId = session.json().id as string;
    const order = await authed('POST', '/api/v1/sales/orders', {
      warehouseId: warehouseA,
      channel: 'COUNTER',
      paymentMode: 'CASH',
      idempotencyKey: 'counter-sale-0001',
      items: [{ productId, quantity: 2 }],
    });
    expect(order.statusCode).toBe(201);
    const confirmed = await authed('POST', `/api/v1/sales/orders/${order.json().id}/confirm`, {
      sessionId,
      tenders: [{ method: 'CASH', amount: 30 }],
    });
    expect(confirmed.statusCode).toBe(200);

    const payments = await app
      .get(DatabaseService)
      .db.select()
      .from(salePayments)
      .where(eq(salePayments.salesOrderId, order.json().id as string));
    expect(payments).toHaveLength(1);
    expect(payments[0]?.method).toBe('CASH');
    expect(Number(payments[0]?.amount)).toBe(30);

    const closed = await authed('POST', `/api/v1/cash/sessions/${sessionId}/close`, {
      countedCash: 120,
    });
    expect(closed.statusCode).toBe(200);
    expect(Number(closed.json().expectedCash)).toBe(120);
  });

  it('queues marketplace stock only for a product that already has a listing', async () => {
    const accessToken = await token();
    const listed = await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      headers: { authorization: `Bearer ${accessToken}` },
      payload: { sku: 'ML-1', name: 'Anunciado', price: 15 },
    });
    const plain = await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      headers: { authorization: `Bearer ${accessToken}` },
      payload: { sku: 'ML-2', name: 'Sem anúncio', price: 15 },
    });
    const listedId = listed.json().id as string;
    const plainId = plain.json().id as string;
    const db = app.get(DatabaseService).db;
    const [account] = await db
      .insert(marketplaceAccounts)
      .values({
        organizationId: organizationA,
        channel: 'MERCADO_LIVRE',
        externalSellerId: 'seller-1',
        accessToken: 'token',
        refreshToken: 'refresh',
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      })
      .returning();
    await db.insert(marketplaceListings).values({
      organizationId: organizationA,
      accountId: account!.id,
      productId: listedId,
      externalId: 'MLB1',
      categoryId: 'MLB1055',
      imageUrl: 'https://example.com/item.jpg',
      title: 'Anunciado',
      description: 'Anúncio de teste',
      price: '15.0000',
      condition: 'NEW',
    });

    for (const [productId, key] of [
      [listedId, 'ml-receipt-listed-0001'],
      [plainId, 'ml-receipt-plain-0001'],
    ] as const) {
      expect(
        (
          await app.inject({
            method: 'POST',
            url: '/api/v1/inventory/movements',
            headers: { authorization: `Bearer ${accessToken}` },
            payload: {
              warehouseId: warehouseA,
              productId,
              type: 'RECEIPT',
              quantity: 4,
              idempotencyKey: key,
              reason: 'Entrada',
            },
          })
        ).statusCode,
      ).toBe(201);
    }

    const queued = await db
      .select()
      .from(marketplaceStockOutbox)
      .where(eq(marketplaceStockOutbox.organizationId, organizationA));
    expect(queued.map((row) => row.productId)).toEqual([listedId]);
  });
});
