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
  SYNC_DATABASE_URL: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z
      .string()
      .url()
      .refine(
        (value) => value.startsWith('postgresql://') || value.startsWith('postgres://'),
        'SYNC_DATABASE_URL must use the postgres or postgresql protocol',
      )
      .optional(),
  ),
  SYNC_ORGANIZATION_ID: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z.string().uuid().optional(),
  ),
  SYNC_INTERVAL_SECONDS: z.coerce.number().int().positive().max(3600).default(3),
  KOMMEX_PG_BIN: optionalEnv,
  KOMMEX_BACKUP_DIR: optionalEnv,
  KOMMEX_BACKUP_UPLOAD_URL: optionalUrl,
  KOMMEX_BACKUP_UPLOAD_TOKEN: optionalEnv,
  APP_JWT_SECRET: z.string().min(64),
  APP_SECRETS_KEY: z.string().min(64),
  APP_JWT_ISSUER: z.string().min(1).default('kommex-api'),
  APP_JWT_EXPIRATION_SECONDS: z.coerce.number().int().positive().default(43_200),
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
    z.string().min(8).optional(),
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
  KOMMEX_LAN_NAME: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z.string().trim().min(1).max(253).optional(),
  ),
  KOMMEX_SYNC_FILE: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z.string().min(1).optional(),
  ),
  KOMMEX_PRINCIPAL: z.preprocess((value) => {
    if (value === undefined || value === null || value === '') return undefined;
    if (value === true || value === '1' || value === 'true' || value === 'yes') return true;
    return false;
  }, z.boolean().optional()),
  KOMMEX_LAN_PORT: z.preprocess(
    (value) => (value === '' || value === undefined || value === null ? undefined : value),
    z.coerce.number().int().positive().max(65535).optional(),
  ),
  KOMMEX_VERSION: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z
      .string()
      .regex(/^\d+(?:\.\d+){1,3}$/)
      .optional(),
  ),
  KOMMEX_RELEASE_URL: optionalUrl,
  KOMMEX_UPDATER_URL: optionalUrl,
  KOMMEX_UPDATER_TOKEN: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z.string().min(32).optional(),
  ),
}).superRefine((value, context) => {
  const hasUpdater = Boolean(value.KOMMEX_UPDATER_URL);
  const hasToken = Boolean(value.KOMMEX_UPDATER_TOKEN);
  if (hasUpdater === hasToken) return;
  context.addIssue({
    code: z.ZodIssueCode.custom,
    path: ['KOMMEX_UPDATER_URL'],
    message: 'KOMMEX_UPDATER_URL and KOMMEX_UPDATER_TOKEN must be set together',
  });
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
