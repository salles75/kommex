import NetInfo from '@react-native-community/netinfo';
import {
  createCustomerRequestSchema,
  createSalesOrderRequestSchema,
  customerListItemSchema,
  dashboardSummarySchema,
  productListItemSchema,
  salesOrderListItemSchema,
  stockPositionSchema,
  type CreateCustomerRequest,
  type CreateSalesOrderRequest,
  type CustomerListItem,
  type DashboardSummary,
  type ProductListItem,
  type SalesOrderListItem,
  type StockPosition,
} from '@kommex/contracts';
import * as Crypto from 'expo-crypto';
import { z } from 'zod';

import { ApiError, apiRequest } from '@/api/client';
import { enqueueCommand, readCache, replaceCache, type CacheCollection } from '@/offline/database';

export const customerSchema = customerListItemSchema;
export type Customer = CustomerListItem;

export const productSchema = productListItemSchema;
export type Product = ProductListItem;

export const inventorySchema = stockPositionSchema;
export type InventoryPosition = StockPosition;

export const saleSchema = salesOrderListItemSchema;
export type Sale = SalesOrderListItem;

export const dashboardSchema = dashboardSummarySchema;
export type { DashboardSummary };

export type CachedCollection<T> = {
  items: T[];
  source: 'server' | 'cache';
};

function parseCollection<T, Input>(
  payload: unknown,
  schema: z.ZodType<T, z.ZodTypeDef, Input>,
): T[] {
  const direct = z.array(schema).safeParse(payload);
  if (direct.success) {
    return direct.data;
  }
  const envelope = z
    .object({ items: z.array(schema) })
    .passthrough()
    .safeParse(payload);
  if (envelope.success) {
    return envelope.data.items;
  }
  throw new ApiError('A lista retornada pela API é inválida.', {
    code: 'invalid_response',
  });
}

async function fetchCollection<T extends { id: string }, Input>(
  organizationId: string,
  collection: CacheCollection,
  path: string,
  schema: z.ZodType<T, z.ZodTypeDef, Input>,
): Promise<CachedCollection<T>> {
  try {
    const payload = await apiRequest<unknown>(path);
    const items = parseCollection(payload, schema);
    await replaceCache(organizationId, collection, items);
    return { items, source: 'server' };
  } catch (error) {
    const cached = await readCache<T>(organizationId, collection);
    if (cached.length === 0) {
      throw error;
    }
    return { items: cached, source: 'cache' };
  }
}

export const resources = {
  dashboard: async (): Promise<DashboardSummary> => {
    const payload = await apiRequest<unknown>('/dashboard');
    const parsed = dashboardSchema.safeParse(payload);
    if (!parsed.success) {
      throw new ApiError('O resumo retornado pela API é inválido.', {
        code: 'invalid_response',
      });
    }
    return parsed.data;
  },

  customers: (organizationId: string) =>
    fetchCollection<Customer, z.input<typeof customerSchema>>(
      organizationId,
      'customers',
      '/customers',
      customerSchema,
    ),

  products: (organizationId: string) =>
    fetchCollection<Product, z.input<typeof productSchema>>(
      organizationId,
      'products',
      '/products',
      productSchema,
    ),

  inventory: (organizationId: string) =>
    fetchCollection<InventoryPosition, z.input<typeof inventorySchema>>(
      organizationId,
      'inventory',
      '/inventory/stock',
      inventorySchema,
    ),

  sales: (organizationId: string) =>
    fetchCollection<Sale, z.input<typeof saleSchema>>(
      organizationId,
      'sales',
      '/sales/orders',
      saleSchema,
    ),
};

export async function submitCustomer(input: CreateCustomerRequest): Promise<'created'> {
  const payload = createCustomerRequestSchema.parse(input);
  const state = await NetInfo.fetch();
  if (state.isConnected && state.isInternetReachable !== false) {
    await apiRequest('/customers', { method: 'POST', body: payload });
    return 'created';
  }
  throw new ApiError(
    'O cadastro de clientes exige conexão porque a API ainda não oferece idempotência para esse comando.',
    { code: 'network' },
  );
}

const createdSaleSchema = z.object({ id: z.string().uuid() });

async function createAndConfirmSale(payload: CreateSalesOrderRequest): Promise<void> {
  const createdPayload = await apiRequest<unknown>('/sales/orders', {
    method: 'POST',
    body: payload,
  });
  const created = createdSaleSchema.safeParse(createdPayload);
  if (!created.success) {
    throw new ApiError('A API não identificou a venda criada.', {
      code: 'invalid_response',
    });
  }
  await apiRequest(`/sales/orders/${created.data.id}/confirm`, {
    method: 'POST',
  });
}

export async function submitSale(
  organizationId: string,
  input: Omit<CreateSalesOrderRequest, 'idempotencyKey'>,
): Promise<'confirmed' | 'queued'> {
  const idempotencyKey = Crypto.randomUUID();
  const payload = createSalesOrderRequestSchema.parse({
    ...input,
    idempotencyKey,
  });
  const state = await NetInfo.fetch();
  if (state.isConnected && state.isInternetReachable !== false) {
    try {
      await createAndConfirmSale(payload);
      return 'confirmed';
    } catch (error) {
      if (!(error instanceof ApiError) || (error.code !== 'network' && error.code !== 'timeout')) {
        throw error;
      }
    }
  }
  await enqueueCommand({
    organizationId,
    route: '/sales/orders',
    method: 'POST',
    payload,
    idempotencyKey,
  });
  return 'queued';
}
