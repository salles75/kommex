import { z } from 'zod';

import {
  decimalInputSchema,
  idempotencyKeySchema,
  optionalNullableString,
  timestampSchema,
  uniqueProductItems,
  uuidSchema,
} from './common';

export const documentStatusSchema = z.enum(['DRAFT', 'CONFIRMED', 'CANCELED']);
export type DocumentStatus = z.infer<typeof documentStatusSchema>;

export const createSalesReturnRequestSchema = z
  .object({
    salesOrderId: uuidSchema,
    idempotencyKey: idempotencyKeySchema,
    notes: optionalNullableString(z.string().trim().min(1).max(5000)),
    items: z
      .array(
        z
          .object({
            productId: uuidSchema,
            quantity: decimalInputSchema.positive(),
          })
          .strict(),
      )
      .min(1)
      .max(100),
  })
  .strict()
  .superRefine((value, context) => uniqueProductItems(value.items, context));
export type CreateSalesReturnRequest = z.infer<typeof createSalesReturnRequestSchema>;

export const salesReturnItemSchema = z.object({
  id: uuidSchema,
  productId: uuidSchema,
  productName: z.string(),
  sku: z.string(),
  quantity: z.number().positive(),
  unitPrice: z.number().nonnegative(),
  lineTotal: z.number().nonnegative(),
});
export type SalesReturnItem = z.infer<typeof salesReturnItemSchema>;

export const salesReturnSchema = z.object({
  id: uuidSchema,
  number: z.string(),
  salesOrderId: uuidSchema,
  warehouseId: uuidSchema,
  warehouseName: z.string(),
  status: documentStatusSchema,
  total: z.number().nonnegative(),
  notes: z.string().nullable(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
  confirmedAt: timestampSchema.nullable(),
  canceledAt: timestampSchema.nullable(),
  items: z.array(salesReturnItemSchema),
  idempotent: z.boolean().optional(),
});
export type SalesReturn = z.infer<typeof salesReturnSchema>;

export const createPurchaseReturnRequestSchema = z
  .object({
    purchaseOrderId: uuidSchema,
    idempotencyKey: idempotencyKeySchema,
    notes: optionalNullableString(z.string().trim().min(1).max(5000)),
    items: z
      .array(
        z
          .object({
            productId: uuidSchema,
            quantity: decimalInputSchema.positive(),
          })
          .strict(),
      )
      .min(1)
      .max(100),
  })
  .strict()
  .superRefine((value, context) => uniqueProductItems(value.items, context));
export type CreatePurchaseReturnRequest = z.infer<typeof createPurchaseReturnRequestSchema>;

export const purchaseReturnItemSchema = z.object({
  id: uuidSchema,
  productId: uuidSchema,
  productName: z.string(),
  sku: z.string(),
  quantity: z.number().positive(),
  unitCost: z.number().nonnegative(),
  lineTotal: z.number().nonnegative(),
});
export type PurchaseReturnItem = z.infer<typeof purchaseReturnItemSchema>;

export const purchaseReturnSchema = z.object({
  id: uuidSchema,
  number: z.string(),
  purchaseOrderId: uuidSchema,
  warehouseId: uuidSchema,
  warehouseName: z.string(),
  status: documentStatusSchema,
  total: z.number().nonnegative(),
  notes: z.string().nullable(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
  confirmedAt: timestampSchema.nullable(),
  canceledAt: timestampSchema.nullable(),
  items: z.array(purchaseReturnItemSchema),
  idempotent: z.boolean().optional(),
});
export type PurchaseReturn = z.infer<typeof purchaseReturnSchema>;
