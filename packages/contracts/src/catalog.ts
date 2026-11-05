import { z } from 'zod';

import {
  decimalInputSchema,
  optionalNullableDecimalSchema,
  optionalNullableString,
  timestampSchema,
  uuidSchema,
} from './common';

export const productKindSchema = z.enum(['PRODUCT', 'SERVICE']);
export type ProductKind = z.infer<typeof productKindSchema>;
export const productStatusSchema = z.enum(['ACTIVE', 'INACTIVE']);
export type ProductStatus = z.infer<typeof productStatusSchema>;
export const productUnitSchema = z.enum(['UN', 'PC', 'CX', 'KG', 'G', 'L', 'ML', 'M', 'M2', 'M3']);
export type ProductUnit = z.infer<typeof productUnitSchema>;

export const minimumStockModeSchema = z.enum(['AUTOMATIC', 'MANUAL']);
export type MinimumStockMode = z.infer<typeof minimumStockModeSchema>;
export const inventoryStorageTypeSchema = z.enum([
  'GENERAL',
  'PICKING',
  'BULK',
  'RECEIVING',
  'QUARANTINE',
  'RETURNS',
  'COLD',
  'HIGH_VALUE',
]);
export type InventoryStorageType = z.infer<typeof inventoryStorageTypeSchema>;
export const locationOccupancyModeSchema = z.enum(['SHARED', 'EXCLUSIVE']);
export type LocationOccupancyMode = z.infer<typeof locationOccupancyModeSchema>;
export const minimumStockSourceSchema = z.enum(['AUTOMATIC', 'MANUAL', 'NONE']);
export type MinimumStockSource = z.infer<typeof minimumStockSourceSchema>;

const optionalSkuSchema = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.string().trim().min(1).max(80).optional(),
);

const productRequestFields = {
  sku: optionalSkuSchema,
  code: optionalSkuSchema,
  barcode: optionalNullableString(z.string().trim().min(1).max(80)),
  kind: productKindSchema.optional(),
  name: z.string().trim().min(2).max(160),
  description: optionalNullableString(z.string().trim().min(1).max(5000)),
  category: optionalNullableString(z.string().trim().min(1).max(120)),
  brand: optionalNullableString(z.string().trim().min(1).max(120)),
  unit: productUnitSchema.optional(),
  costPrice: optionalNullableDecimalSchema,
  price: decimalInputSchema.nonnegative(),
  minimumPrice: optionalNullableDecimalSchema,
  wholesalePrice: optionalNullableDecimalSchema,
  maxDiscountPercent: decimalInputSchema.min(0).max(100).nullable().optional(),
  markupPercent: decimalInputSchema.min(0).max(9999.99).nullable().optional(),
  wholesaleMarkupPercent: decimalInputSchema.min(0).max(9999.99).nullable().optional(),
  trackStock: z.boolean().optional(),
  minimumStockMode: minimumStockModeSchema.optional(),
  coverageDays: z.number().int().min(1).max(365).nullable().optional(),
  minimumStock: optionalNullableDecimalSchema,
  maximumStock: optionalNullableDecimalSchema,
  storageType: inventoryStorageTypeSchema.nullable().optional(),
  preferredLocationId: uuidSchema.nullable().optional(),
  ncm: optionalNullableString(
    z
      .string()
      .trim()
      .regex(/^\d{8}$/, 'NCM must contain 8 digits'),
  ),
  cest: optionalNullableString(
    z
      .string()
      .trim()
      .regex(/^\d{7}$/, 'CEST must contain 7 digits'),
  ),
  originCode: optionalNullableString(
    z
      .string()
      .trim()
      .regex(/^[0-8]$/, 'originCode must be between 0 and 8'),
  ),
  taxRate: decimalInputSchema.min(0).max(100).nullable().optional(),
  cfopInternal: optionalNullableString(z.string().trim().regex(/^\d{4}$/, 'CFOP must contain 4 digits')),
  cfopInterstate: optionalNullableString(
    z.string().trim().regex(/^\d{4}$/, 'CFOP must contain 4 digits'),
  ),
  icmsCst: optionalNullableString(z.string().trim().regex(/^\d{2,3}$/)),
  icmsCsosn: optionalNullableString(z.string().trim().regex(/^\d{3,4}$/)),
  pisCst: optionalNullableString(z.string().trim().regex(/^\d{2}$/)),
  cofinsCst: optionalNullableString(z.string().trim().regex(/^\d{2}$/)),
  icmsRate: decimalInputSchema.min(0).max(100).nullable().optional(),
  icmsDestinationRate: decimalInputSchema.min(0).max(100).nullable().optional(),
  pisRate: decimalInputSchema.min(0).max(100).nullable().optional(),
  cofinsRate: decimalInputSchema.min(0).max(100).nullable().optional(),
  ibsCbsCst: optionalNullableString(z.string().trim().regex(/^\d{3}$/, 'CST do IBS/CBS must contain 3 digits')),
  cClassTrib: optionalNullableString(
    z.string().trim().regex(/^\d{6}$/, 'cClassTrib must contain 6 digits'),
  ),
  grossWeight: optionalNullableDecimalSchema,
  netWeight: optionalNullableDecimalSchema,
  dimensionsLength: optionalNullableDecimalSchema,
  dimensionsWidth: optionalNullableDecimalSchema,
  dimensionsHeight: optionalNullableDecimalSchema,
  notes: optionalNullableString(z.string().trim().min(1).max(5000)),
  status: productStatusSchema.optional(),
  active: z.boolean().optional(),
};

interface ProductCoherenceInput {
  minimumStock?: number | null | undefined;
  maximumStock?: number | null | undefined;
  minimumPrice?: number | null | undefined;
  price?: number | undefined;
  netWeight?: number | null | undefined;
  grossWeight?: number | null | undefined;
  status?: ProductStatus | undefined;
  active?: boolean | undefined;
  ibsCbsCst?: string | null | undefined;
  cClassTrib?: string | null | undefined;
}

function validateProductCoherence(value: ProductCoherenceInput, context: z.RefinementCtx): void {
  if (
    value.minimumStock != null &&
    value.maximumStock != null &&
    value.minimumStock > value.maximumStock
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['maximumStock'],
      message: 'maximumStock must be greater than or equal to minimumStock',
    });
  }
  if (value.minimumPrice != null && value.price != null && value.minimumPrice > value.price) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['minimumPrice'],
      message: 'minimumPrice must be less than or equal to price',
    });
  }
  if (value.netWeight != null && value.grossWeight != null && value.netWeight > value.grossWeight) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['netWeight'],
      message: 'netWeight must be less than or equal to grossWeight',
    });
  }
  if (value.ibsCbsCst && value.cClassTrib && !value.cClassTrib.startsWith(value.ibsCbsCst)) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['cClassTrib'],
      message: 'O cClassTrib precisa começar com o CST do IBS e da CBS.',
    });
  }
  if (
    value.status !== undefined &&
    value.active !== undefined &&
    value.active !== (value.status === 'ACTIVE')
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['active'],
      message: 'active must match status',
    });
  }
}

export const createProductRequestSchema = z
  .object(productRequestFields)
  .strict()
  .superRefine((value, context) =>
    validateProductCoherence(value as ProductCoherenceInput, context),
  );
export type CreateProductRequest = z.infer<typeof createProductRequestSchema>;

export const importProductsRequestSchema = z
  .object({
    fileName: z.string().trim().min(1).max(180),
    contentBase64: z.string().trim().min(1).max(2_500_000),
  })
  .strict();
export type ImportProductsRequest = z.infer<typeof importProductsRequestSchema>;

export const updateProductRequestSchema = z
  .object(productRequestFields)
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, 'At least one field must be provided')
  .superRefine((value, context) =>
    validateProductCoherence(value as ProductCoherenceInput, context),
  );
export type UpdateProductRequest = z.infer<typeof updateProductRequestSchema>;

export const productSchema = z.object({
  id: uuidSchema,
  sku: z.string(),
  code: z.string(),
  barcode: z.string().nullable().optional(),
  kind: productKindSchema.optional(),
  name: z.string(),
  description: z.string().nullable().optional(),
  category: z.string().nullable().optional(),
  brand: z.string().nullable().optional(),
  unit: productUnitSchema.optional(),
  costPrice: z.number().nonnegative().nullable().optional(),
  price: z.number().nonnegative(),
  minimumPrice: z.number().nonnegative().nullable().optional(),
  wholesalePrice: z.number().nonnegative().nullable().optional(),
  maxDiscountPercent: z.number().min(0).max(100).nullable().optional(),
  trackStock: z.boolean().optional(),
  minimumStockMode: minimumStockModeSchema.optional(),
  coverageDays: z.number().int().min(1).max(365).nullable().optional(),
  minimumStock: z.number().nonnegative().nullable().optional(),
  maximumStock: z.number().nonnegative().nullable().optional(),
  storageType: inventoryStorageTypeSchema.nullable().optional(),
  preferredLocationId: uuidSchema.nullable().optional(),
  suggestedMinimumStock: z.number().nonnegative().optional(),
  effectiveMinimumStock: z.number().nonnegative().nullable().optional(),
  averageDailySales: z.number().nonnegative().optional(),
  salesLookbackDays: z.number().int().positive().optional(),
  minimumStockSource: minimumStockSourceSchema.optional(),
  ncm: z.string().nullable().optional(),
  cest: z.string().nullable().optional(),
  originCode: z.string().nullable().optional(),
  taxRate: z.number().min(0).max(100).nullable().optional(),
  cfopInternal: z.string().nullable().optional(),
  cfopInterstate: z.string().nullable().optional(),
  icmsCst: z.string().nullable().optional(),
  icmsCsosn: z.string().nullable().optional(),
  pisCst: z.string().nullable().optional(),
  cofinsCst: z.string().nullable().optional(),
  icmsRate: z.number().min(0).max(100).nullable().optional(),
  icmsDestinationRate: z.number().min(0).max(100).nullable().optional(),
  pisRate: z.number().min(0).max(100).nullable().optional(),
  cofinsRate: z.number().min(0).max(100).nullable().optional(),
  ibsCbsCst: z.string().nullable().optional(),
  cClassTrib: z.string().nullable().optional(),
  grossWeight: z.number().nonnegative().nullable().optional(),
  netWeight: z.number().nonnegative().nullable().optional(),
  dimensionsLength: z.number().nonnegative().nullable().optional(),
  dimensionsWidth: z.number().nonnegative().nullable().optional(),
  dimensionsHeight: z.number().nonnegative().nullable().optional(),
  notes: z.string().nullable().optional(),
  status: productStatusSchema.optional(),
  active: z.boolean(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});
export type Product = z.infer<typeof productSchema>;

export const productListItemSchema = productSchema
  .pick({
    id: true,
    sku: true,
    name: true,
    description: true,
    price: true,
    active: true,
  })
  .extend({
    price: z.coerce.number().finite(),
    description: z.string().nullable().optional(),
    active: z.boolean().optional(),
  });
export type ProductListItem = z.infer<typeof productListItemSchema>;
