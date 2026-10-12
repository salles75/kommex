import { z } from 'zod';

import {
  decimalInputSchema,
  idempotencyKeySchema,
  optionalNullableString,
  timestampSchema,
  uuidSchema,
} from './common';

// Picking task status
export const pickingTaskStatusSchema = z.enum(['PENDING', 'IN_PROGRESS', 'COMPLETED', 'CHECKED', 'CANCELED']);
export type PickingTaskStatus = z.infer<typeof pickingTaskStatusSchema>;

// Create picking task request
export const createPickingTaskRequestSchema = z
  .object({
    salesOrderId: uuidSchema,
    warehouseId: uuidSchema,
    assignedTo: uuidSchema.optional(),
    notes: optionalNullableString(z.string().trim().min(1).max(5000)),
  })
  .strict();
export type CreatePickingTaskRequest = z.infer<typeof createPickingTaskRequestSchema>;

// Picking task item
export const pickingTaskItemSchema = z.object({
  id: uuidSchema,
  productId: uuidSchema,
  productName: z.string(),
  sku: z.string().nullable(),
  ean: z.string().nullable(),
  locationId: uuidSchema.nullable(),
  locationCode: z.string().nullable().optional(),
  lotCode: z.string().nullable().optional(),
  expiresOn: z.string().nullable().optional(),
  grossWeight: z.number().nullable().optional(),
  requestedQuantity: z.number().positive(),
  pickedQuantity: z.number().nonnegative(),
  checkedQuantity: z.number().nonnegative(),
});
export type PickingTaskItem = z.infer<typeof pickingTaskItemSchema>;

// Picking task detail
export const pickingTaskSchema = z.object({
  id: uuidSchema,
  number: z.string(),
  salesOrderId: uuidSchema,
  salesOrderNumber: z.string().optional(),
  warehouseId: uuidSchema,
  warehouseName: z.string(),
  status: pickingTaskStatusSchema,
  assignedTo: uuidSchema.nullable(),
  assignedToName: z.string().nullable().optional(),
  assignedAt: timestampSchema.nullable(),
  startedAt: timestampSchema.nullable(),
  completedAt: timestampSchema.nullable(),
  checkedAt: timestampSchema.nullable(),
  canceledAt: timestampSchema.nullable(),
  notes: z.string().nullable(),
  createdBy: uuidSchema,
  createdByName: z.string().optional(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
  items: z.array(pickingTaskItemSchema).optional(),
});
export type PickingTask = z.infer<typeof pickingTaskSchema>;

// Start picking request
export const startPickingRequestSchema = z.object({}).strict();
export type StartPickingRequest = z.infer<typeof startPickingRequestSchema>;

// Scan and pick item request
export const scanAndPickItemRequestSchema = z
  .object({
    productId: uuidSchema,
    scannedCode: z.string().trim().min(1).max(100),
    quantity: decimalInputSchema.positive(),
  })
  .strict();
export type ScanAndPickItemRequest = z.infer<typeof scanAndPickItemRequestSchema>;

// Complete picking task request
export const completePickingTaskRequestSchema = z
  .object({
    notes: optionalNullableString(z.string().trim().min(1).max(5000)),
  })
  .strict();
export type CompletePickingTaskRequest = z.infer<typeof completePickingTaskRequestSchema>;

// Scan and check item request (conference/packing check)
export const scanAndCheckItemRequestSchema = z
  .object({
    productId: uuidSchema,
    scannedCode: z.string().trim().min(1).max(100),
    quantity: decimalInputSchema.positive(),
  })
  .strict();
export type ScanAndCheckItemRequest = z.infer<typeof scanAndCheckItemRequestSchema>;

// Complete check request (finish conference)
export const completeCheckRequestSchema = z
  .object({
    notes: optionalNullableString(z.string().trim().min(1).max(5000)),
  })
  .strict();
export type CompleteCheckRequest = z.infer<typeof completeCheckRequestSchema>;

// Cancel picking task request
export const cancelPickingTaskRequestSchema = z
  .object({
    reason: z.string().trim().min(2).max(500),
  })
  .strict();
export type CancelPickingTaskRequest = z.infer<typeof cancelPickingTaskRequestSchema>;

// Create shipment request
export const createShipmentRequestSchema = z
  .object({
    pickingTaskId: uuidSchema,
    trackingCode: optionalNullableString(z.string().trim().min(1).max(100)),
    carrierName: optionalNullableString(z.string().trim().min(1).max(160)),
    notes: optionalNullableString(z.string().trim().min(1).max(5000)),
    idempotencyKey: idempotencyKeySchema,
  })
  .strict();
export type CreateShipmentRequest = z.infer<typeof createShipmentRequestSchema>;

// Shipment detail
export const shipmentSchema = z.object({
  id: uuidSchema,
  number: z.string(),
  salesOrderId: uuidSchema,
  salesOrderNumber: z.string().optional(),
  pickingTaskId: uuidSchema,
  pickingTaskNumber: z.string().optional(),
  warehouseId: uuidSchema,
  warehouseName: z.string(),
  shippedAt: timestampSchema,
  shippedBy: uuidSchema,
  shippedByName: z.string().optional(),
  trackingCode: z.string().nullable(),
  carrierName: z.string().nullable(),
  notes: z.string().nullable(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
  idempotent: z.boolean().optional(),
});
export type Shipment = z.infer<typeof shipmentSchema>;
