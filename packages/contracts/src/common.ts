import { z } from 'zod';

export const uuidSchema = z.string().uuid();
export const idempotencyKeySchema = z.string().trim().min(8).max(120);
export const decimalInputSchema = z.number().finite().max(999_999_999_999_999);

export const roleSchema = z.enum(['OWNER', 'ADMIN', 'MEMBER', 'CASHIER', 'SELLER']);
export type Role = z.infer<typeof roleSchema>;

export const timestampSchema = z.string().datetime();

export const optionalNullableString = (schema: z.ZodString) =>
  z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? null : value),
    schema.nullable().optional(),
  );

export const optionalNullableDecimalSchema = decimalInputSchema.nonnegative().nullable().optional();

export function digitsOnly(value: string): string {
  return value.replace(/\D/g, '');
}

export function isValidCpf(value: string): boolean {
  const digits = digitsOnly(value);
  if (digits.length !== 11 || /^(\d)\1+$/.test(digits)) return false;
  const check = (length: number): number => {
    let sum = 0;
    for (let index = 0; index < length; index += 1) {
      sum += Number(digits[index]) * (length + 1 - index);
    }
    const remainder = (sum * 10) % 11;
    return remainder === 10 ? 0 : remainder;
  };
  return check(9) === Number(digits[9]) && check(10) === Number(digits[10]);
}

export function isValidCnpj(value: string): boolean {
  const digits = digitsOnly(value);
  if (digits.length !== 14 || /^(\d)\1+$/.test(digits)) return false;
  const digit = (length: 12 | 13): number => {
    const weights =
      length === 12
        ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
        : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const sum = weights.reduce((total, weight, index) => total + Number(digits[index]) * weight, 0);
    const remainder = sum % 11;
    return remainder < 2 ? 0 : 11 - remainder;
  };
  return digit(12) === Number(digits[12]) && digit(13) === Number(digits[13]);
}

export function isValidBrazilianDocument(value: string): boolean {
  const digits = digitsOnly(value);
  return digits.length === 11 ? isValidCpf(digits) : isValidCnpj(digits);
}

export const brazilianDocumentSchema = z.preprocess(
  (value) => (typeof value === 'string' ? digitsOnly(value) : value),
  z.string().refine(isValidBrazilianDocument, 'Invalid CPF or CNPJ'),
);

export const optionalBrazilianDocumentSchema = z.preprocess((value) => {
  if (value == null) return value;
  if (typeof value !== 'string') return value;
  const digits = digitsOnly(value);
  return digits || null;
}, z.string().refine(isValidBrazilianDocument, 'Invalid CPF or CNPJ').nullable().optional());

export const optionalCnpjSchema = z.preprocess((value) => {
  if (value == null) return value;
  if (typeof value !== 'string') return value;
  const digits = digitsOnly(value);
  return digits || null;
}, z.string().refine(isValidCnpj, 'Invalid CNPJ').nullable().optional());

export const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected an ISO date (YYYY-MM-DD)')
  .refine((value) => {
    const [year, month, day] = value.split('-').map(Number);
    const date = new Date(Date.UTC(year!, month! - 1, day));
    return (
      date.getUTCFullYear() === year &&
      date.getUTCMonth() === month! - 1 &&
      date.getUTCDate() === day
    );
  }, 'Invalid calendar date');

export const uniqueProductItems = (
  items: Array<{ productId: string }>,
  context: z.RefinementCtx,
  path = 'items',
): void => {
  const seen = new Set<string>();
  items.forEach((item, index) => {
    if (seen.has(item.productId)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: [path, index, 'productId'],
        message: 'Each product may appear only once',
      });
    }
    seen.add(item.productId);
  });
};

export const problemDetailsSchema = z.object({
  type: z.string(),
  title: z.string(),
  status: z.number().int(),
  detail: z.string().optional(),
  instance: z.string().optional(),
  code: z.string().optional(),
  request_id: z.string().optional(),
  errors: z.record(z.array(z.string())).optional(),
});
export type ProblemDetails = z.infer<typeof problemDetailsSchema>;
