import { z } from 'zod';

export const uuidSchema = z.string().uuid();
export const idempotencyKeySchema = z.string().trim().min(8).max(120);
export const decimalInputSchema = z.number().finite().max(999_999_999_999_999);

export const roleSchema = z.enum(['OWNER', 'ADMIN', 'MEMBER']);
export type Role = z.infer<typeof roleSchema>;

export const timestampSchema = z.string().datetime();

export const optionalNullableString = (schema: z.ZodString) =>
  z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? null : value),
    schema.nullable().optional(),
  );

export const optionalNullableDecimalSchema = decimalInputSchema.nonnegative().nullable().optional();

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
