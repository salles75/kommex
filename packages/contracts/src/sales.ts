import { z } from 'zod';

import { decimalInputSchema, idempotencyKeySchema, timestampSchema, uuidSchema } from './common';

export const createSalesOrderRequestSchema = z
  .object({
    warehouseId: uuidSchema,
    customerId: uuidSchema.optional(),
    priceListId: uuidSchema.optional(),
    idempotencyKey: idempotencyKeySchema,
    items: z
      .array(
        z
          .object({
            productId: uuidSchema,
            quantity: decimalInputSchema.positive(),
            unitPrice: decimalInputSchema.nonnegative().optional(),
          })
          .strict(),
      )
      .min(1)
      .max(100),
  })
  .strict();
export type CreateSalesOrderRequest = z.infer<typeof createSalesOrderRequestSchema>;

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
  reserved: z.boolean().optional(),
  total: z.number().nonnegative(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema.optional(),
  confirmedAt: timestampSchema.nullable().optional(),
  canceledAt: timestampSchema.nullable().optional(),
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
