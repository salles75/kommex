import { z } from 'zod';

const optionalEnv = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.string().min(1).optional(),
);

const optionalUrl = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.string().url().optional(),
);

const environmentSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().max(65535).default(8080),
  DATABASE_URL: z
    .string()
    .url()
    .refine(
      (value) => value.startsWith('postgresql://') || value.startsWith('postgres://'),
      'DATABASE_URL must use the postgres or postgresql protocol',
    ),
  APP_JWT_SECRET: z.string().min(64),
  APP_SECRETS_KEY: z.string().min(64),
  APP_JWT_ISSUER: z.string().min(1).default('kommex-api'),
  APP_JWT_EXPIRATION_SECONDS: z.coerce.number().int().positive().default(28800),
  APP_CORS_ALLOWED_ORIGINS: z.string().default('http://localhost:3000'),
  APP_BOOTSTRAP_ORGANIZATION_NAME: z.string().optional(),
  APP_BOOTSTRAP_ORGANIZATION_SLUG: z.string().optional(),
  APP_BOOTSTRAP_BRANCH_NAME: z.string().optional(),
  APP_BOOTSTRAP_ADMIN_NAME: z.string().optional(),
  APP_BOOTSTRAP_ADMIN_EMAIL: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z.string().email().optional(),
  ),
  APP_BOOTSTRAP_ADMIN_PASSWORD: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z.string().min(12).optional(),
  ),
  FISCAL_PROVIDER: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.enum(['sandbox']).optional(),
  ),
  MERCADO_LIVRE_CLIENT_ID: optionalEnv,
  MERCADO_LIVRE_CLIENT_SECRET: optionalEnv,
  MERCADO_LIVRE_REDIRECT_URI: optionalUrl,
  SHOPEE_PARTNER_ID: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.string().regex(/^\d+$/).optional(),
  ),
  SHOPEE_PARTNER_KEY: optionalEnv,
  SHOPEE_REDIRECT_URI: optionalUrl,
  SHOPEE_HOST: optionalUrl,
});

export type Environment = z.infer<typeof environmentSchema>;

let cached: Environment | undefined;

export function environment(): Environment {
  cached ??= environmentSchema.parse(process.env);
  return cached;
}

export function resetEnvironmentForTests(): void {
  cached = undefined;
}
