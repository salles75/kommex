import { z } from 'zod';

import { decimalInputSchema, idempotencyKeySchema, timestampSchema, uuidSchema } from './common';

export const createSalesOrderRequestSchema = z
  .object({
    warehouseId: uuidSchema,
    customerId: uuidSchema.optional(),
    priceListId: uuidSchema.optional(),
    channel: z.enum(['COUNTER', 'ORDER', 'FIELD']).optional(),
    paymentMode: z.enum(['CASH', 'CREDIT']).optional(),
    notes: z.string().trim().max(500).optional(),
    sellerUserId: uuidSchema.optional(),
    carrierName: z.string().trim().max(160).optional(),
    freightAmount: decimalInputSchema.nonnegative().optional(),
    installmentCount: z.number().int().min(1).max(48).optional(),
    discountPercent: decimalInputSchema.min(0).max(100).optional(),
    idempotencyKey: idempotencyKeySchema,
    items: z
      .array(
        z
          .object({
            productId: uuidSchema,
            quantity: decimalInputSchema.positive(),
            unitPrice: decimalInputSchema.nonnegative().optional(),
            discountPercent: decimalInputSchema.min(0).max(100).optional(),
            packageId: uuidSchema.optional(),
          })
          .strict(),
      )
      .min(1)
      .max(100),
  })
  .strict();
export type CreateSalesOrderRequest = z.infer<typeof createSalesOrderRequestSchema>;

export const updateSalesOrderRequestSchema = createSalesOrderRequestSchema
  .omit({ idempotencyKey: true })
  .strict();
export type UpdateSalesOrderRequest = z.infer<typeof updateSalesOrderRequestSchema>;

export const confirmSalesOrderRequestSchema = z.preprocess(
  (value) => value ?? {},
  z
    .object({
      sessionId: uuidSchema.optional(),
      tenders: z
        .array(
          z
            .object({
              method: z.enum(['CASH', 'PIX', 'CARD', 'DEBIT', 'STORE_CREDIT']),
              amount: decimalInputSchema.positive(),
              voucherId: uuidSchema.optional(),
              authorizationCode: z.string().trim().min(1).max(40).optional(),
            })
            .strict(),
        )
        .max(10)
        .optional(),
    })
    .strict(),
);
export type ConfirmSalesOrderRequest = z.infer<typeof confirmSalesOrderRequestSchema>;

export const salesOrderStatusSchema = z.enum([
  'DRAFT',
  'CONFIRMED',
  'CANCELED',
  'RESERVED',
  'PICKING',
  'SHIPPED',
]);
export const salesOrderSchema = z.object({
  id: uuidSchema,
  warehouseId: uuidSchema,
  warehouseName: z.string().nullable().optional(),
  customerId: uuidSchema.nullable().optional(),
  customerName: z.string().nullable().optional(),
  priceListId: uuidSchema.nullable().optional(),
  priceListName: z.string().nullable().optional(),
  status: salesOrderStatusSchema,
  channel: z.enum(['COUNTER', 'ORDER', 'FIELD']).optional(),
  carrierName: z.string().nullable().optional(),
  customerTaxPayerType: z.enum(['CONTRIBUTOR', 'EXEMPT', 'NON_CONTRIBUTOR']).nullable().optional(),
  customerState: z.string().nullable().optional(),
  issuerState: z.string().nullable().optional(),
  reserved: z.boolean().optional(),
  total: z.number().nonnegative(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema.optional(),
  confirmedAt: timestampSchema.nullable().optional(),
  canceledAt: timestampSchema.nullable().optional(),
  replicaSyncedAt: z.string().nullable().optional(),
  items: z
    .array(
      z.object({
        id: uuidSchema,
        productId: uuidSchema,
        productName: z.string().optional(),
        quantity: z.number().positive(),
        unitPrice: z.number().nonnegative(),
        lineTotal: z.number().nonnegative(),
      }),
    )
    .optional(),
  idempotent: z.boolean().optional(),
});
export type SalesOrder = z.infer<typeof salesOrderSchema>;

export const salesOrderListItemSchema = salesOrderSchema
  .pick({
    id: true,
    customerId: true,
    status: true,
    total: true,
    createdAt: true,
  })
  .extend({
    total: z.coerce.number().finite(),
    createdAt: z.coerce.string(),
  });
export type SalesOrderListItem = z.infer<typeof salesOrderListItemSchema>;
