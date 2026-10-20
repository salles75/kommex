import { z } from 'zod';

import {
  inventoryStorageTypeSchema,
  locationOccupancyModeSchema,
  minimumStockModeSchema,
  minimumStockSourceSchema,
} from './catalog';
import {
  decimalInputSchema,
  idempotencyKeySchema,
  optionalNullableString,
  timestampSchema,
  uniqueProductItems,
  uuidSchema,
} from './common';

export const inventoryMovementTypeSchema = z.enum(['RECEIPT', 'ADJUSTMENT']);
export const createInventoryMovementRequestSchema = z
  .object({
    warehouseId: uuidSchema,
    productId: uuidSchema,
    locationId: uuidSchema.optional(),
    type: inventoryMovementTypeSchema,
    quantity: decimalInputSchema
      .min(-999_999_999_999_999)
      .refine((value) => value !== 0, 'quantity must not be zero'),
    idempotencyKey: idempotencyKeySchema,
    reason: z.string().trim().min(2).max(240),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.type === 'RECEIPT' && value.quantity <= 0) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['quantity'],
        message: 'RECEIPT quantity must be positive',
      });
    }
  });
export type CreateInventoryMovementRequest = z.infer<typeof createInventoryMovementRequestSchema>;

export const inventoryMovementSchema = z.object({
  id: uuidSchema,
  warehouseId: uuidSchema,
  productId: uuidSchema,
  locationId: uuidSchema.nullable().optional(),
  type: z.enum(['RECEIPT', 'ADJUSTMENT', 'SALE', 'TRANSFER', 'RETURN_SALE', 'RETURN_PURCHASE']),
  quantity: z.number(),
  idempotencyKey: z.string(),
  reason: z.string(),
  referenceId: uuidSchema.nullable().optional(),
  createdAt: z.string().datetime(),
  idempotent: z.boolean(),
});
export type InventoryMovement = z.infer<typeof inventoryMovementSchema>;

export const stockBalanceSchema = z.object({
  warehouseId: uuidSchema,
  warehouseName: z.string(),
  productId: uuidSchema,
  productSku: z.string(),
  productCode: z.string().optional(),
  productName: z.string(),
  quantity: z.number().nonnegative(),
  reservedQuantity: z.number().nonnegative(),
  availableQuantity: z.number().nonnegative(),
  locationId: uuidSchema.nullable().optional(),
  locationCode: z.string().nullable().optional(),
  locationName: z.string().nullable().optional(),
  storageType: inventoryStorageTypeSchema.nullable().optional(),
  minimumQuantity: z.number().nonnegative().nullable().optional(),
  suggestedMinimumQuantity: z.number().nonnegative().optional(),
  minimumStockMode: minimumStockModeSchema.optional(),
  minimumStockSource: minimumStockSourceSchema.optional(),
  updatedAt: timestampSchema,
});
export type StockBalance = z.infer<typeof stockBalanceSchema>;

const warehouseProfileFields = {
  code: optionalNullableString(z.string().trim().min(1).max(40)),
  description: optionalNullableString(z.string().trim().min(1).max(500)),
  zipCode: optionalNullableString(z.string().trim().regex(/^\d{8}$/, 'ZIP code must contain 8 digits')),
  street: optionalNullableString(z.string().trim().min(1).max(160)),
  number: optionalNullableString(z.string().trim().min(1).max(20)),
  complement: optionalNullableString(z.string().trim().min(1).max(80)),
  district: optionalNullableString(z.string().trim().min(1).max(80)),
  city: optionalNullableString(z.string().trim().min(1).max(80)),
  state: optionalNullableString(z.string().trim().regex(/^[A-Za-z]{2}$/)),
  contactName: optionalNullableString(z.string().trim().min(1).max(120)),
  phone: optionalNullableString(z.string().trim().min(8).max(20)),
  notes: optionalNullableString(z.string().trim().min(1).max(2000)),
};

const warehouseProfileResponse = {
  code: z.string().nullable(),
  description: z.string().nullable(),
  zipCode: z.string().nullable(),
  street: z.string().nullable(),
  number: z.string().nullable(),
  complement: z.string().nullable(),
  district: z.string().nullable(),
  city: z.string().nullable(),
  state: z.string().nullable(),
  contactName: z.string().nullable(),
  phone: z.string().nullable(),
  notes: z.string().nullable(),
};

export const warehouseSchema = z.object({
  id: uuidSchema,
  branchId: uuidSchema,
  branchName: z.string(),
  name: z.string(),
  ...warehouseProfileResponse,
  active: z.boolean(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});
export type Warehouse = z.infer<typeof warehouseSchema>;

export const createWarehouseRequestSchema = z
  .object({
    branchId: uuidSchema,
    name: z.string().trim().min(2).max(160),
    ...warehouseProfileFields,
  })
  .strict();
export type CreateWarehouseRequest = z.infer<typeof createWarehouseRequestSchema>;

export const updateWarehouseRequestSchema = z
  .object({
    name: z.string().trim().min(2).max(160).optional(),
    active: z.boolean().optional(),
    ...warehouseProfileFields,
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, 'At least one field must be provided');
export type UpdateWarehouseRequest = z.infer<typeof updateWarehouseRequestSchema>;

export const inventoryTransferStatusSchema = z.enum(['DRAFT', 'COMPLETED', 'CANCELED']);
export type InventoryTransferStatus = z.infer<typeof inventoryTransferStatusSchema>;

export const createInventoryTransferRequestSchema = z
  .object({
    fromWarehouseId: uuidSchema,
    toWarehouseId: uuidSchema,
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
  .superRefine((value, context) => {
    if (value.fromWarehouseId === value.toWarehouseId) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['toWarehouseId'],
        message: 'Destination warehouse must be different from the origin',
      });
    }
    uniqueProductItems(value.items, context);
  });
export type CreateInventoryTransferRequest = z.infer<typeof createInventoryTransferRequestSchema>;

export const inventoryTransferItemSchema = z.object({
  id: uuidSchema,
  productId: uuidSchema,
  productName: z.string(),
  sku: z.string(),
  quantity: z.number().positive(),
});
export type InventoryTransferItem = z.infer<typeof inventoryTransferItemSchema>;

export const inventoryTransferSchema = z.object({
  id: uuidSchema,
  number: z.string(),
  fromWarehouseId: uuidSchema,
  fromWarehouseName: z.string(),
  toWarehouseId: uuidSchema,
  toWarehouseName: z.string(),
  status: inventoryTransferStatusSchema,
  notes: z.string().nullable(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
  completedAt: timestampSchema.nullable(),
  canceledAt: timestampSchema.nullable(),
  items: z.array(inventoryTransferItemSchema),
  idempotent: z.boolean().optional(),
});
export type InventoryTransfer = z.infer<typeof inventoryTransferSchema>;

const warehouseLocationRequestFields = {
  warehouseId: uuidSchema,
  code: z.string().trim().min(1).max(40),
  name: z.string().trim().min(2).max(160),
  storageType: inventoryStorageTypeSchema.optional(),
  occupancyMode: locationOccupancyModeSchema.optional(),
  capacityQuantity: decimalInputSchema.positive().nullable().optional(),
  aisle: optionalNullableString(z.string().trim().min(1).max(40)),
  rack: optionalNullableString(z.string().trim().min(1).max(40)),
  shelf: optionalNullableString(z.string().trim().min(1).max(40)),
  bin: optionalNullableString(z.string().trim().min(1).max(40)),
  isDefault: z.boolean().optional(),
  active: z.boolean().optional(),
};

export const createWarehouseLocationRequestSchema = z
  .object(warehouseLocationRequestFields)
  .strict();
export type CreateWarehouseLocationRequest = z.infer<typeof createWarehouseLocationRequestSchema>;

export const updateWarehouseLocationRequestSchema = z
  .object(warehouseLocationRequestFields)
  .omit({ warehouseId: true })
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, 'At least one field must be provided');
export type UpdateWarehouseLocationRequest = z.infer<typeof updateWarehouseLocationRequestSchema>;

export const locationOccupantSchema = z.object({
  productId: uuidSchema,
  productName: z.string(),
  sku: z.string().nullable(),
  quantity: z.number().nonnegative(),
});
export type LocationOccupant = z.infer<typeof locationOccupantSchema>;

export const warehouseLocationSchema = z.object({
  id: uuidSchema,
  warehouseId: uuidSchema,
  warehouseName: z.string(),
  code: z.string(),
  name: z.string(),
  storageType: inventoryStorageTypeSchema,
  occupancyMode: locationOccupancyModeSchema,
  capacityQuantity: z.number().positive().nullable(),
  occupiedQuantity: z.number().nonnegative(),
  remainingQuantity: z.number().nonnegative().nullable(),
  occupantCount: z.number().int().nonnegative(),
  empty: z.boolean(),
  occupants: z.array(locationOccupantSchema),
  aisle: z.string().nullable(),
  rack: z.string().nullable(),
  shelf: z.string().nullable(),
  bin: z.string().nullable(),
  isDefault: z.boolean(),
  active: z.boolean(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});
export type WarehouseLocation = z.infer<typeof warehouseLocationSchema>;

export const locationSuggestionSchema = z.object({
  location: warehouseLocationSchema.nullable(),
  storageType: inventoryStorageTypeSchema,
  reason: z.string(),
});
export type LocationSuggestion = z.infer<typeof locationSuggestionSchema>;

export const stockPositionSchema = stockBalanceSchema
  .pick({
    warehouseId: true,
    warehouseName: true,
    productId: true,
    productName: true,
    productSku: true,
    quantity: true,
  })
  .extend({
    quantity: z.coerce.number().finite(),
  })
  .transform((item) => ({
    ...item,
    id: `${item.warehouseId}:${item.productId}`,
  }));
export type StockPosition = z.infer<typeof stockPositionSchema>;
