import { z } from 'zod';

import {
  decimalInputSchema,
  isoDateSchema,
  timestampSchema,
  uniqueProductItems,
  uuidSchema,
} from './common';

export const priceListKindSchema = z.enum(['RETAIL', 'WHOLESALE', 'PROMOTIONAL']);
export type PriceListKind = z.infer<typeof priceListKindSchema>;
export const priceListStatusSchema = z.enum(['ACTIVE', 'INACTIVE']);
export type PriceListStatus = z.infer<typeof priceListStatusSchema>;

export const priceListItemInputSchema = z
  .object({
    productId: uuidSchema,
    price: decimalInputSchema.nonnegative(),
  })
  .strict();

const priceListRequestFields = {
  code: z.string().trim().min(1).max(40).optional(),
  name: z.string().trim().min(2).max(160),
  kind: priceListKindSchema.optional(),
  validFrom: isoDateSchema.nullable().optional(),
  validTo: isoDateSchema.nullable().optional(),
  isDefault: z.boolean().optional(),
  maxDiscountPercent: decimalInputSchema.min(0).max(100).nullable().optional(),
  markupPercent: decimalInputSchema.min(0).max(9999.99).nullable().optional(),
  status: priceListStatusSchema.optional(),
  items: z.array(priceListItemInputSchema).max(500).optional(),
};

function validatePriceListValidity(
  value: { validFrom?: string | null | undefined; validTo?: string | null | undefined },
  context: z.RefinementCtx,
): void {
  if (value.validFrom && value.validTo && value.validFrom > value.validTo) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['validTo'],
      message: 'validTo must be greater than or equal to validFrom',
    });
  }
}

export const createPriceListRequestSchema = z
  .object(priceListRequestFields)
  .strict()
  .superRefine((value, context) => {
    validatePriceListValidity(value, context);
    if (value.items) uniqueProductItems(value.items, context);
  });
export type CreatePriceListRequest = z.infer<typeof createPriceListRequestSchema>;

export const updatePriceListRequestSchema = z
  .object(priceListRequestFields)
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, 'At least one field must be provided')
  .superRefine((value, context) => {
    validatePriceListValidity(value, context);
    if (value.items) uniqueProductItems(value.items, context);
  });
export type UpdatePriceListRequest = z.infer<typeof updatePriceListRequestSchema>;

export const applyPriceListMarkupRequestSchema = z
  .object({
    markupPercent: decimalInputSchema.min(0).max(9999.99).optional(),
  })
  .strict();
export type ApplyPriceListMarkupRequest = z.infer<typeof applyPriceListMarkupRequestSchema>;

export const priceListItemSchema = z.object({
  id: uuidSchema,
  productId: uuidSchema,
  productName: z.string(),
  sku: z.string(),
  price: z.number().nonnegative(),
});
export type PriceListItem = z.infer<typeof priceListItemSchema>;

export const priceListSchema = z.object({
  id: uuidSchema,
  code: z.string(),
  name: z.string(),
  kind: priceListKindSchema,
  validFrom: isoDateSchema.nullable(),
  validTo: isoDateSchema.nullable(),
  isDefault: z.boolean(),
  maxDiscountPercent: z.number().min(0).max(100).nullable().optional(),
  markupPercent: z.number().min(0).max(9999.99).nullable().optional(),
  status: priceListStatusSchema,
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
  items: z.array(priceListItemSchema).optional(),
});
export type PriceList = z.infer<typeof priceListSchema>;

export const resolvePriceQuerySchema = z
  .object({
    productId: uuidSchema,
    customerId: z.preprocess(
      (value) => (value === '' || value == null ? undefined : value),
      uuidSchema.optional(),
    ),
    priceListId: z.preprocess(
      (value) => (value === '' || value == null ? undefined : value),
      uuidSchema.optional(),
    ),
    quantity: z.preprocess(
      (value) => (value === '' || value == null ? undefined : value),
      z.coerce.number().finite().positive().optional(),
    ),
    packageId: z.preprocess(
      (value) => (value === '' || value == null ? undefined : value),
      uuidSchema.optional(),
    ),
    itemDiscountPercent: z.preprocess(
      (value) => (value === '' || value == null ? undefined : value),
      z.coerce.number().finite().min(0).max(100).optional(),
    ),
    orderDiscountPercent: z.preprocess(
      (value) => (value === '' || value == null ? undefined : value),
      z.coerce.number().finite().min(0).max(100).optional(),
    ),
    unitPrice: z.preprocess(
      (value) => (value === '' || value == null ? undefined : value),
      z.coerce.number().finite().nonnegative().optional(),
    ),
  })
  .strip();
export type ResolvePriceQuery = z.infer<typeof resolvePriceQuerySchema>;

export const resolvedPriceSchema = z.object({
  productId: uuidSchema,
  unitPrice: z.number().nonnegative(),
  minimumPrice: z.number().nonnegative().nullable(),
  maxDiscountPercent: z.number().min(0).max(100),
  listUnitPrice: z.number().nonnegative(),
  discountPercent: z.number().min(0).max(100),
  limited: z.boolean(),
  source: z.enum(['PRICE_LIST', 'PRODUCT']),
  priceListId: uuidSchema.nullable(),
  priceListName: z.string().nullable(),
  unitProfit: z.string().nullable(),
  lineProfit: z.string().nullable(),
  belowCost: z.boolean(),
});
export type ResolvedPrice = z.infer<typeof resolvedPriceSchema>;

const optionalDecimalQuery = z.preprocess(
  (value) => (value === '' || value == null ? undefined : String(value).trim().replace(',', '.')),
  z
    .string()
    .regex(/^\d+(\.\d{1,4})?$/)
    .optional(),
);

export const salePreviewQuerySchema = z
  .object({
    cost: optionalDecimalQuery,
    markupPercent: optionalDecimalQuery,
    price: optionalDecimalQuery,
    minimumPrice: optionalDecimalQuery,
  })
  .strip();
export type SalePreviewQuery = z.infer<typeof salePreviewQuerySchema>;

export const salePreviewSchema = z.object({
  salePrice: z.string().nullable(),
  fromMarkup: z.boolean(),
  cost: z.string().nullable(),
  profit: z.string().nullable(),
  belowCost: z.boolean(),
  belowMinimum: z.boolean(),
});
export type SalePreview = z.infer<typeof salePreviewSchema>;
