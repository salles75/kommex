import { z } from 'zod';

import {
  decimalInputSchema,
  idempotencyKeySchema,
  optionalNullableString,
  timestampSchema,
  uuidSchema,
} from './common';

export const purchaseOrderStatusSchema = z.enum(['DRAFT', 'APPROVED', 'RECEIVED', 'CANCELED']);
export type PurchaseOrderStatus = z.infer<typeof purchaseOrderStatusSchema>;

const purchaseOrderRequestBaseSchema = z
  .object({
    supplierId: uuidSchema,
    warehouseId: uuidSchema,
    notes: optionalNullableString(z.string().trim().min(1).max(5000)),
    items: z
      .array(
        z
          .object({
            productId: uuidSchema,
            quantity: decimalInputSchema.positive(),
            unitCost: decimalInputSchema.nonnegative(),
            lotCode: z.string().trim().min(1).max(80).optional(),
            expiresOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
          })
          .strict(),
      )
      .min(1)
      .max(100),
  })
  .strict();

function enforceUniqueProducts(
  value: { items: Array<{ productId: string }> },
  context: z.RefinementCtx,
) {
    const seen = new Set<string>();
    value.items.forEach((item, index) => {
      if (seen.has(item.productId)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['items', index, 'productId'],
          message: 'Each product may appear only once in an order',
        });
      }
      seen.add(item.productId);
    });
}

export const createPurchaseOrderRequestSchema = purchaseOrderRequestBaseSchema
  .extend({ idempotencyKey: idempotencyKeySchema })
  .strict()
  .superRefine(enforceUniqueProducts);
export type CreatePurchaseOrderRequest = z.infer<typeof createPurchaseOrderRequestSchema>;

export const updatePurchaseOrderRequestSchema =
  purchaseOrderRequestBaseSchema.superRefine(enforceUniqueProducts);
export type UpdatePurchaseOrderRequest = z.infer<typeof updatePurchaseOrderRequestSchema>;

export const receivePurchaseRequestSchema = z
  .object({
    placements: z
      .array(
        z
          .object({
            productId: uuidSchema,
            locationCode: z.string().trim().min(1).max(40),
          })
          .strict(),
      )
      .max(100)
      .optional(),
  })
  .strict()
  .superRefine((value, context) => {
    const seen = new Set<string>();
    value.placements?.forEach((placement, index) => {
      if (seen.has(placement.productId)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['placements', index, 'productId'],
          message: 'Each product may be placed only once',
        });
      }
      seen.add(placement.productId);
    });
  });
export type ReceivePurchaseRequest = z.infer<typeof receivePurchaseRequestSchema>;

export const purchaseOrderItemSchema = z.object({
  id: uuidSchema,
  productId: uuidSchema,
  productName: z.string(),
  sku: z.string(),
  barcode: z.string().nullable().optional(),
  quantity: z.number().positive(),
  unitCost: z.number().nonnegative(),
  lineTotal: z.number().nonnegative(),
  lotCode: z.string().nullable().optional(),
  expiresOn: z.string().nullable().optional(),
  createdAt: timestampSchema,
});
export type PurchaseOrderItem = z.infer<typeof purchaseOrderItemSchema>;

export const purchaseOrderSchema = z.object({
  id: uuidSchema,
  number: z.string(),
  supplierId: uuidSchema,
  supplierName: z.string(),
  warehouseId: uuidSchema,
  warehouseName: z.string(),
  status: purchaseOrderStatusSchema,
  total: z.number().nonnegative(),
  notes: z.string().nullable(),
  nfeAccessKey: z.string().nullable().optional(),
  nfeNumber: z.string().nullable().optional(),
  nfeSeries: z.string().nullable().optional(),
  nfeIssuedAt: timestampSchema.nullable().optional(),
  createdBy: uuidSchema,
  approvedBy: uuidSchema.nullable(),
  approvedAt: timestampSchema.nullable(),
  receivedBy: uuidSchema.nullable(),
  receivedAt: timestampSchema.nullable(),
  canceledBy: uuidSchema.nullable(),
  canceledAt: timestampSchema.nullable(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
  items: z.array(purchaseOrderItemSchema),
  idempotent: z.boolean().optional(),
});
export type PurchaseOrder = z.infer<typeof purchaseOrderSchema>;

const nfeXmlSchema = z.string().trim().min(20).max(5_000_000);

export const previewNfeRequestSchema = z.object({ xml: nfeXmlSchema }).strict();
export type PreviewNfeRequest = z.infer<typeof previewNfeRequestSchema>;

export const importNfeRequestSchema = z
  .object({
    xml: nfeXmlSchema,
    warehouseId: uuidSchema,
    idempotencyKey: idempotencyKeySchema,
    createMissingSupplier: z.boolean().optional(),
    createMissingProducts: z.boolean().optional(),
    updateExistingBySku: z.boolean().optional(),
    items: z
      .array(
        z
          .object({
            itemNumber: z.number().int().positive(),
            productId: uuidSchema.optional(),
            createProduct: z.boolean().optional(),
          })
          .strict(),
      )
      .max(500)
      .optional(),
  })
  .strict();
export type ImportNfeRequest = z.infer<typeof importNfeRequestSchema>;

export const nfePreviewItemSchema = z.object({
  itemNumber: z.number().int().positive(),
  sku: z.string(),
  barcode: z.string().nullable(),
  name: z.string(),
  ncm: z.string().nullable(),
  unit: z.string(),
  quantity: z.number().positive(),
  unitCost: z.number().nonnegative(),
  lineTotal: z.number().nonnegative(),
  match: z.enum(['SKU', 'BARCODE', 'NONE']),
  productId: uuidSchema.nullable(),
  productName: z.string().nullable(),
});
export type NfePreviewItem = z.infer<typeof nfePreviewItemSchema>;

export const nfePreviewSchema = z.object({
  accessKey: z.string(),
  number: z.string(),
  series: z.string(),
  issuedAt: timestampSchema.nullable(),
  supplier: z.object({
    document: z.string(),
    name: z.string(),
    stateRegistration: z.string().nullable(),
    matched: z.boolean(),
    supplierId: uuidSchema.nullable(),
    supplierName: z.string().nullable(),
  }),
  alreadyImported: z.boolean(),
  existingPurchaseOrderId: uuidSchema.nullable(),
  items: z.array(nfePreviewItemSchema),
  unmatchedCount: z.number().int().nonnegative(),
});
export type NfePreview = z.infer<typeof nfePreviewSchema>;
