import { z } from 'zod';

import { decimalInputSchema, uuidSchema } from './common';

export const printerRoleSchema = z.enum(['RECEIPT', 'QUOTE', 'INVOICE']);
export const printerPaperSchema = z.enum(['THERMAL_58', 'THERMAL_80', 'A4']);
export type PrinterRole = z.infer<typeof printerRoleSchema>;
export type PrinterPaper = z.infer<typeof printerPaperSchema>;

function paperMatchesRole(role: PrinterRole, paper: PrinterPaper): boolean {
  if (role === 'INVOICE') return paper === 'A4';
  return paper === 'THERMAL_58' || paper === 'THERMAL_80';
}

export const createPrinterRequestSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    role: printerRoleSchema,
    paper: printerPaperSchema,
    copies: z.number().int().min(1).max(5).optional(),
    isDefault: z.boolean().optional(),
    systemName: z.string().trim().min(1).max(120).nullable().optional(),
    networkHost: z.string().trim().min(1).max(80).nullable().optional(),
    networkPort: z.number().int().min(1).max(65535).optional(),
  })
  .strict()
  .superRefine((input, context) => {
    if (!paperMatchesRole(input.role, input.paper)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['paper'],
        message: 'Paper does not match the printer role',
      });
    }
  });
export type CreatePrinterRequest = z.infer<typeof createPrinterRequestSchema>;

export const updatePrinterRequestSchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    paper: printerPaperSchema.optional(),
    copies: z.number().int().min(1).max(5).optional(),
    active: z.boolean().optional(),
    isDefault: z.boolean().optional(),
    systemName: z.string().trim().min(1).max(120).nullable().optional(),
    networkHost: z.string().trim().min(1).max(80).nullable().optional(),
    networkPort: z.number().int().min(1).max(65535).optional(),
  })
  .strict();
export type UpdatePrinterRequest = z.infer<typeof updatePrinterRequestSchema>;

export const printQuoteRequestSchema = z
  .object({
    customerId: uuidSchema.optional(),
    discountPercent: decimalInputSchema.min(0).max(100).optional(),
    items: z
      .array(
        z
          .object({
            productId: uuidSchema,
            quantity: decimalInputSchema.positive(),
            unitPrice: decimalInputSchema.nonnegative().optional(),
            discountPercent: decimalInputSchema.min(0).max(100).optional(),
          })
          .strict(),
      )
      .min(1)
      .max(100),
  })
  .strict();
export type PrintQuoteRequest = z.infer<typeof printQuoteRequestSchema>;

export const printLineSchema = z.object({
  name: z.string(),
  sku: z.string().nullable(),
  quantity: z.number(),
  unitPrice: z.number(),
  discountAmount: z.number(),
  lineTotal: z.number(),
});

export const printDocumentSchema = z.object({
  kind: printerRoleSchema,
  title: z.string(),
  paper: printerPaperSchema,
  copies: z.number().int().min(1).max(5),
  printerName: z.string().nullable(),
  systemName: z.string().nullable(),
  issuerName: z.string(),
  issuerDocument: z.string().nullable(),
  issuerAddress: z.string().nullable(),
  customerName: z.string().nullable(),
  customerDocument: z.string().nullable(),
  number: z.string().nullable(),
  issuedAt: z.string(),
  items: z.array(printLineSchema),
  discountTotal: z.number(),
  surchargeTotal: z.number().optional(),
  operatorName: z.string().nullable().optional(),
  total: z.number(),
  payments: z.array(z.object({ method: z.string(), amount: z.number() })),
  changeAmount: z.number(),
  fiscalStatus: z.string().nullable(),
  fiscalNumber: z.string().nullable(),
  fiscalProtocol: z.string().nullable(),
  note: z.string(),
});
export type PrintDocument = z.infer<typeof printDocumentSchema>;
