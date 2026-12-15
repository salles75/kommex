import { z } from 'zod';

import { permissionSchema } from './access';
import {
  decimalInputSchema,
  idempotencyKeySchema,
  isoDateSchema,
  optionalCnpjSchema,
  timestampSchema,
  uniqueProductItems,
  uuidSchema,
} from './common';

export const taxRegimeSchema = z.enum(['SIMPLES_NACIONAL', 'LUCRO_PRESUMIDO', 'LUCRO_REAL']);
export const salesChannelSchema = z.enum(['COUNTER', 'ORDER', 'FIELD']);
export const paymentModeSchema = z.enum(['CASH', 'CREDIT']);
export const tenderMethodSchema = z.enum(['CASH', 'PIX', 'CARD', 'DEBIT', 'STORE_CREDIT']);
export const fiscalKindSchema = z.enum(['NFCE', 'NFE']);

const optionalText = (max: number) =>
  z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? null : value),
    z.string().trim().min(1).max(max).nullable().optional(),
  );

const optionalChoice = (values: [string, ...string[]]) =>
  z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? null : value),
    z.enum(values).nullable().optional(),
  );

const optionalCityCode = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? null : value),
  z
    .string()
    .trim()
    .regex(/^[0-9]{7}$/)
    .nullable()
    .optional(),
);

export const updateOrganizationRequestSchema = z
  .object({
    name: z.string().trim().min(2).max(160).optional(),
    document: optionalCnpjSchema,
    stateRegistration: optionalText(40),
    municipalRegistration: optionalText(40),
    taxRegime: taxRegimeSchema.nullable().optional(),
    ibsCbsEmission: z.boolean().optional(),
    email: z.string().trim().toLowerCase().email().nullable().optional(),
    phone: optionalText(40),
    zipCode: optionalText(20),
    street: optionalText(160),
    number: optionalText(30),
    complement: optionalText(120),
    district: optionalText(120),
    city: optionalText(120),
    cityCode: optionalCityCode,
    state: z
      .string()
      .trim()
      .regex(/^[A-Z]{2}$/)
      .nullable()
      .optional(),
    pixKey: optionalText(77),
    pixKeyType: optionalChoice(['CPF', 'CNPJ', 'EMAIL', 'PHONE', 'EVP']),
    bankName: optionalText(80),
    bankAgency: optionalText(10),
    bankAccount: optionalText(20),
    bankAccountDigit: optionalText(2),
    bankAccountType: optionalChoice(['CORRENTE', 'POUPANCA']),
  })
  .strict();
export type UpdateOrganizationRequest = z.infer<typeof updateOrganizationRequestSchema>;

export const setBaseComputerRequestSchema = z
  .object({
    name: z.string().trim().min(2).max(40).optional(),
    clear: z.literal(true).optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.clear) return;
    if (!value.name) {
      context.addIssue({
        code: 'custom',
        path: ['name'],
        message: 'Dê um nome curto a este computador.',
      });
    }
  });

export type SetBaseComputerRequest = z.infer<typeof setBaseComputerRequestSchema>;

export const pixQrRequestSchema = z
  .object({
    amount: z.string().trim().min(1).max(20),
  })
  .strict();
export type PixQrRequest = z.infer<typeof pixQrRequestSchema>;

export const updateBranchRequestSchema = z
  .object({
    name: z.string().trim().min(2).max(160).optional(),
    document: optionalCnpjSchema,
    stateRegistration: optionalText(40),
    phone: optionalText(40),
    zipCode: optionalText(20),
    street: optionalText(160),
    number: optionalText(30),
    complement: optionalText(120),
    district: optionalText(120),
    city: optionalText(120),
    cityCode: optionalCityCode,
    state: z
      .string()
      .trim()
      .regex(/^[A-Z]{2}$/)
      .nullable()
      .optional(),
    defaultWarehouseId: uuidSchema.nullable().optional(),
    fiscalEnvironment: z.enum(['HOMOLOGATION', 'PRODUCTION']).optional(),
    crt: z
      .string()
      .trim()
      .regex(/^[1-4]$/)
      .nullable()
      .optional(),
    nfeSeries: z.string().trim().min(1).max(10).optional(),
    nfceSeries: z.string().trim().min(1).max(10).optional(),
    nfceMaxAmount: decimalInputSchema.positive().max(999_999_999).optional(),
    nfceContingencyMaxAmount: decimalInputSchema.positive().max(999_999_999).optional(),
    nfceCscId: optionalText(10),
    nfceCscToken: optionalText(80),
    nfceCancelMinutes: z.number().int().min(1).max(10080).optional(),
    nfeCancelMinutes: z.number().int().min(1).max(10080).optional(),
  })
  .strict();
export type UpdateBranchRequest = z.infer<typeof updateBranchRequestSchema>;

export const createUserRequestSchema = z
  .object({
    name: z.string().trim().min(2).max(160),
    email: z.string().trim().toLowerCase().email(),
    password: z.string().min(8).max(200),
    roleId: uuidSchema,
    commissionPercent: decimalInputSchema.min(0).max(100).nullable().optional(),
  })
  .strict();
export type CreateUserRequest = z.infer<typeof createUserRequestSchema>;

export const updateUserRequestSchema = z
  .object({
    name: z.string().trim().min(2).max(160).optional(),
    email: z.string().trim().toLowerCase().email().max(254).optional(),
    roleId: uuidSchema.optional(),
    active: z.boolean().optional(),
    commissionPercent: decimalInputSchema.min(0).max(100).nullable().optional(),
    password: z.string().min(8).max(200).optional(),
  })
  .strict();

export const createOrganizationRoleRequestSchema = z
  .object({
    name: z.string().trim().min(2).max(80),
    permissions: z.array(permissionSchema).max(40),
  })
  .strict();
export type CreateOrganizationRoleRequest = z.infer<typeof createOrganizationRoleRequestSchema>;

export const updateOrganizationRoleRequestSchema = z
  .object({
    name: z.string().trim().min(2).max(80).optional(),
    permissions: z.array(permissionSchema).max(40).optional(),
    active: z.boolean().optional(),
  })
  .strict();
export type UpdateOrganizationRoleRequest = z.infer<typeof updateOrganizationRoleRequestSchema>;
export type UpdateUserRequest = z.infer<typeof updateUserRequestSchema>;

export const openCashSessionRequestSchema = z
  .object({
    registerId: uuidSchema,
    openingAmount: decimalInputSchema.nonnegative(),
    idempotencyKey: idempotencyKeySchema,
  })
  .strict();
export type OpenCashSessionRequest = z.infer<typeof openCashSessionRequestSchema>;

export const createCashRegisterRequestSchema = z
  .object({
    branchId: uuidSchema,
    warehouseId: uuidSchema,
    name: z.string().trim().min(2).max(80),
  })
  .strict();
export type CreateCashRegisterRequest = z.infer<typeof createCashRegisterRequestSchema>;

export const cashMovementRequestSchema = z
  .object({
    kind: z.enum(['WITHDRAWAL', 'SUPPLY']),
    amount: decimalInputSchema.positive(),
    reason: z.string().trim().min(3).max(200),
  })
  .strict();
export type CashMovementRequest = z.infer<typeof cashMovementRequestSchema>;

export const closeCashSessionRequestSchema = z
  .object({
    countedCash: decimalInputSchema.nonnegative(),
  })
  .strict();
export type CloseCashSessionRequest = z.infer<typeof closeCashSessionRequestSchema>;

export const uploadFiscalCertificateRequestSchema = z
  .object({
    branchId: uuidSchema,
    pfxBase64: z.string().trim().min(32).max(200_000),
    password: z.string().max(200),
  })
  .strict();
export type UploadFiscalCertificateRequest = z.infer<typeof uploadFiscalCertificateRequestSchema>;

export const issueFiscalDocumentRequestSchema = z
  .object({
    salesOrderId: uuidSchema,
    kind: fiscalKindSchema,
    contingency: z.boolean().optional(),
    idempotencyKey: idempotencyKeySchema,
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
      .max(100)
      .optional(),
  })
  .strict();
export type IssueFiscalDocumentRequest = z.infer<typeof issueFiscalDocumentRequestSchema>;

export const correctFiscalDocumentRequestSchema = z
  .object({
    text: z.string().trim().min(15).max(1000),
    idempotencyKey: idempotencyKeySchema,
  })
  .strict();
export type CorrectFiscalDocumentRequest = z.infer<typeof correctFiscalDocumentRequestSchema>;

export const issueReturnFiscalDocumentRequestSchema = z
  .object({
    salesReturnId: uuidSchema.optional(),
    purchaseReturnId: uuidSchema.optional(),
    idempotencyKey: idempotencyKeySchema,
  })
  .strict()
  .refine(
    (value) => Number(Boolean(value.salesReturnId)) + Number(Boolean(value.purchaseReturnId)) === 1,
    'Informe a devolução de venda ou a de compra.',
  );
export type IssueReturnFiscalDocumentRequest = z.infer<typeof issueReturnFiscalDocumentRequestSchema>;

export const settleTitleRequestSchema = z
  .object({
    amount: decimalInputSchema.positive(),
  })
  .strict();
export type SettleTitleRequest = z.infer<typeof settleTitleRequestSchema>;

export const createInventoryCountRequestSchema = z
  .object({
    warehouseId: uuidSchema,
    idempotencyKey: idempotencyKeySchema,
    items: z
      .array(
        z
          .object({
            productId: uuidSchema,
            countedQuantity: decimalInputSchema.nonnegative(),
          })
          .strict(),
      )
      .min(1)
      .max(500),
  })
  .strict()
  .superRefine((value, context) => uniqueProductItems(value.items, context));
export type CreateInventoryCountRequest = z.infer<typeof createInventoryCountRequestSchema>;

export const inventoryCountStatusSchema = z.enum(['DRAFT', 'POSTED', 'CANCELED']);
export const inventoryCountItemSchema = z.object({
  id: uuidSchema,
  productId: uuidSchema,
  productName: z.string(),
  productSku: z.string().nullable(),
  countedQuantity: z.number().nonnegative(),
  systemQuantity: z.number().nonnegative().nullable(),
});
export const inventoryCountSchema = z.object({
  id: uuidSchema,
  warehouseId: uuidSchema,
  warehouseName: z.string(),
  status: inventoryCountStatusSchema,
  itemCount: z.number().int().nonnegative(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
  postedAt: timestampSchema.nullable(),
  items: z.array(inventoryCountItemSchema).optional(),
});
export type InventoryCount = z.infer<typeof inventoryCountSchema>;

export const createProductPackageRequestSchema = z
  .object({
    productId: uuidSchema,
    name: z.string().trim().min(1).max(80),
    factor: decimalInputSchema.positive(),
    barcode: z.string().trim().min(1).max(80).optional(),
  })
  .strict();
export type CreateProductPackageRequest = z.infer<typeof createProductPackageRequestSchema>;

export const createPriceBreakRequestSchema = z
  .object({
    productId: uuidSchema,
    minQuantity: decimalInputSchema.positive(),
    price: decimalInputSchema.nonnegative(),
  })
  .strict();
export type CreatePriceBreakRequest = z.infer<typeof createPriceBreakRequestSchema>;

export const salesDayQuerySchema = z
  .object({
    date: isoDateSchema,
    span: z.enum(['1', '7']).optional(),
  })
  .strict();
export type SalesDayQuery = z.infer<typeof salesDayQuerySchema>;

export const reportPeriodQuerySchema = z
  .object({
    from: isoDateSchema,
    to: isoDateSchema,
  })
  .strict();
export type ReportPeriodQuery = z.infer<typeof reportPeriodQuerySchema>;

export const abcReportQuerySchema = z
  .object({
    from: isoDateSchema,
    to: isoDateSchema,
    warehouseId: uuidSchema.optional(),
    seller: z.union([z.literal('none'), uuidSchema]).optional(),
    category: z.string().trim().min(1).max(120).optional(),
    brand: z.string().trim().min(1).max(120).optional(),
    channel: salesChannelSchema.optional(),
    metric: z.enum(['value', 'quantity']).optional(),
  })
  .strict();
export type AbcReportQuery = z.infer<typeof abcReportQuerySchema>;

export const reportFileFormatSchema = z.enum(['xlsx', 'pdf']);
export type ReportFileFormat = z.infer<typeof reportFileFormatSchema>;

export const reportPeriodExportQuerySchema = z
  .object({
    from: isoDateSchema,
    to: isoDateSchema,
    format: reportFileFormatSchema,
  })
  .strict();
export type ReportPeriodExportQuery = z.infer<typeof reportPeriodExportQuerySchema>;

export const abcReportExportQuerySchema = abcReportQuerySchema
  .extend({
    format: reportFileFormatSchema,
  })
  .strict();
export type AbcReportExportQuery = z.infer<typeof abcReportExportQuerySchema>;
