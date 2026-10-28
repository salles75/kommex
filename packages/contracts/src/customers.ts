import { z } from 'zod';

import {
  isoDateSchema,
  optionalBrazilianDocumentSchema,
  optionalNullableDecimalSchema,
  optionalNullableString,
  timestampSchema,
  uuidSchema,
} from './common';

export const customerKindSchema = z.enum(['PERSON', 'COMPANY']);
export type CustomerKind = z.infer<typeof customerKindSchema>;
export const customerStatusSchema = z.enum(['ACTIVE', 'INACTIVE', 'BLOCKED']);
export type CustomerStatus = z.infer<typeof customerStatusSchema>;
export const customerTaxPayerTypeSchema = z.enum(['CONTRIBUTOR', 'EXEMPT', 'NON_CONTRIBUTOR']);
export type CustomerTaxPayerType = z.infer<typeof customerTaxPayerTypeSchema>;

const customerRequestFields = {
  code: z.string().trim().min(1).max(40).optional(),
  kind: customerKindSchema.optional(),
  name: z.string().trim().min(2).max(160),
  tradeName: optionalNullableString(z.string().trim().min(1).max(160)),
  document: optionalBrazilianDocumentSchema,
  stateRegistration: optionalNullableString(z.string().trim().min(1).max(40)),
  municipalRegistration: optionalNullableString(z.string().trim().min(1).max(40)),
  taxPayerType: customerTaxPayerTypeSchema.optional(),
  contactName: optionalNullableString(z.string().trim().min(1).max(160)),
  email: optionalNullableString(z.string().trim().email().max(254)),
  phone: optionalNullableString(z.string().trim().min(7).max(40)),
  mobile: optionalNullableString(z.string().trim().min(7).max(40)),
  birthDate: isoDateSchema.nullable().optional(),
  zipCode: optionalNullableString(z.string().trim().min(3).max(20)),
  street: optionalNullableString(z.string().trim().min(1).max(160)),
  number: optionalNullableString(z.string().trim().min(1).max(30)),
  complement: optionalNullableString(z.string().trim().min(1).max(120)),
  district: optionalNullableString(z.string().trim().min(1).max(120)),
  city: optionalNullableString(z.string().trim().min(1).max(120)),
  cityCode: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? null : value),
    z
      .string()
      .trim()
      .regex(/^[0-9]{7}$/)
      .nullable()
      .optional(),
  ),
  state: optionalNullableString(z.string().trim().min(1).max(80)),
  country: z.string().trim().min(2).max(80).optional(),
  creditLimit: optionalNullableDecimalSchema,
  paymentTermsDays: z.number().int().min(0).max(36_500).optional(),
  priceListId: uuidSchema.nullable().optional(),
  notes: optionalNullableString(z.string().trim().min(1).max(5000)),
  status: customerStatusSchema.optional(),
};

type DocumentKindFields = {
  document?: string | null | undefined;
  kind?: 'PERSON' | 'COMPANY' | undefined;
};

function validateDocumentKind(value: DocumentKindFields, context: z.RefinementCtx) {
  if (!value.document || !value.kind) return;
  const inferredKind = value.document.length === 11 ? 'PERSON' : 'COMPANY';
  if (value.kind !== inferredKind) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['kind'],
      message: `Document requires kind ${inferredKind}`,
    });
  }
}

function inferDocumentKind<T extends DocumentKindFields>(value: T): T {
  if (!value.kind && value.document) {
    return { ...value, kind: value.document.length === 11 ? 'PERSON' : 'COMPANY' };
  }
  return value;
}

export const createCustomerRequestSchema = z
  .object(customerRequestFields)
  .strict()
  .superRefine(validateDocumentKind)
  .transform(inferDocumentKind);
export type CreateCustomerRequest = z.infer<typeof createCustomerRequestSchema>;

export const updateCustomerRequestSchema = z
  .object(customerRequestFields)
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, 'At least one field must be provided')
  .superRefine(validateDocumentKind)
  .transform(inferDocumentKind);
export type UpdateCustomerRequest = z.infer<typeof updateCustomerRequestSchema>;

export const customerSchema = z.object({
  id: uuidSchema,
  code: z.string().optional(),
  kind: customerKindSchema.optional(),
  name: z.string(),
  tradeName: z.string().nullable().optional(),
  email: z.string().email().nullable().optional(),
  phone: z.string().nullable().optional(),
  mobile: z.string().nullable().optional(),
  document: z.string().nullable().optional(),
  stateRegistration: z.string().nullable().optional(),
  municipalRegistration: z.string().nullable().optional(),
  taxPayerType: customerTaxPayerTypeSchema.optional(),
  contactName: z.string().nullable().optional(),
  birthDate: isoDateSchema.nullable().optional(),
  zipCode: z.string().nullable().optional(),
  street: z.string().nullable().optional(),
  number: z.string().nullable().optional(),
  complement: z.string().nullable().optional(),
  district: z.string().nullable().optional(),
  city: z.string().nullable().optional(),
  cityCode: z.string().nullable().optional(),
  state: z.string().nullable().optional(),
  country: z.string().optional(),
  creditLimit: z.number().nonnegative().nullable().optional(),
  paymentTermsDays: z.number().int().nonnegative().optional(),
  priceListId: uuidSchema.nullable().optional(),
  priceListName: z.string().nullable().optional(),
  notes: z.string().nullable().optional(),
  status: customerStatusSchema.optional(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema.optional(),
});
export type Customer = z.infer<typeof customerSchema>;

export const supplierKindSchema = customerKindSchema;
export type SupplierKind = z.infer<typeof supplierKindSchema>;
export const supplierStatusSchema = z.enum(['ACTIVE', 'INACTIVE', 'BLOCKED']);
export type SupplierStatus = z.infer<typeof supplierStatusSchema>;
export const supplierTaxPayerTypeSchema = customerTaxPayerTypeSchema;
export type SupplierTaxPayerType = z.infer<typeof supplierTaxPayerTypeSchema>;

const supplierRequestFields = {
  code: z.string().trim().min(1).max(40).optional(),
  kind: supplierKindSchema.optional(),
  name: z.string().trim().min(2).max(160),
  tradeName: optionalNullableString(z.string().trim().min(1).max(160)),
  document: optionalBrazilianDocumentSchema,
  stateRegistration: optionalNullableString(z.string().trim().min(1).max(40)),
  municipalRegistration: optionalNullableString(z.string().trim().min(1).max(40)),
  taxPayerType: supplierTaxPayerTypeSchema.optional(),
  contactName: optionalNullableString(z.string().trim().min(1).max(160)),
  email: optionalNullableString(z.string().trim().email().max(254)),
  phone: optionalNullableString(z.string().trim().min(7).max(40)),
  mobile: optionalNullableString(z.string().trim().min(7).max(40)),
  zipCode: optionalNullableString(z.string().trim().min(3).max(20)),
  street: optionalNullableString(z.string().trim().min(1).max(160)),
  number: optionalNullableString(z.string().trim().min(1).max(30)),
  complement: optionalNullableString(z.string().trim().min(1).max(120)),
  district: optionalNullableString(z.string().trim().min(1).max(120)),
  city: optionalNullableString(z.string().trim().min(1).max(120)),
  state: optionalNullableString(z.string().trim().min(1).max(80)),
  country: z.string().trim().min(2).max(80).optional(),
  notes: optionalNullableString(z.string().trim().min(1).max(5000)),
  status: supplierStatusSchema.optional(),
};

export const createSupplierRequestSchema = z
  .object(supplierRequestFields)
  .strict()
  .superRefine(validateDocumentKind)
  .transform(inferDocumentKind);
export type CreateSupplierRequest = z.infer<typeof createSupplierRequestSchema>;

export const updateSupplierRequestSchema = z
  .object(supplierRequestFields)
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, 'At least one field must be provided')
  .superRefine(validateDocumentKind)
  .transform(inferDocumentKind);
export type UpdateSupplierRequest = z.infer<typeof updateSupplierRequestSchema>;

export const supplierSchema = z.object({
  id: uuidSchema,
  code: z.string(),
  kind: supplierKindSchema,
  name: z.string(),
  tradeName: z.string().nullable(),
  document: z.string().nullable(),
  stateRegistration: z.string().nullable(),
  municipalRegistration: z.string().nullable(),
  taxPayerType: supplierTaxPayerTypeSchema,
  contactName: z.string().nullable(),
  email: z.string().email().nullable(),
  phone: z.string().nullable(),
  mobile: z.string().nullable(),
  zipCode: z.string().nullable(),
  street: z.string().nullable(),
  number: z.string().nullable(),
  complement: z.string().nullable(),
  district: z.string().nullable(),
  city: z.string().nullable(),
  state: z.string().nullable(),
  country: z.string(),
  notes: z.string().nullable(),
  status: supplierStatusSchema,
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});
export type Supplier = z.infer<typeof supplierSchema>;

export const customerListItemSchema = customerSchema.pick({
  id: true,
  name: true,
  email: true,
  phone: true,
  document: true,
});
export type CustomerListItem = z.infer<typeof customerListItemSchema>;
