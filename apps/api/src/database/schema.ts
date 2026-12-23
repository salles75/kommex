import {
  bigint,
  boolean,
  char,
  check,
  customType,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

// Colunas de réplica. synced_at nulo significa que a linha ainda não foi para a nuvem.
const syncColumns = {
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  deviceId: uuid('device_id'),
  version: integer('version').notNull().default(1),
  replicaSyncedAt: timestamp('replica_synced_at', { withTimezone: true }),
};

const timestamps = {
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  ...syncColumns,
};

export const movementType = pgEnum('inventory_movement_type', [
  'RECEIPT',
  'ADJUSTMENT',
  'SALE',
  'TRANSFER',
  'RETURN_SALE',
  'RETURN_PURCHASE',
]);
export const salesOrderStatus = pgEnum('sales_order_status', [
  'DRAFT',
  'CONFIRMED',
  'CANCELED',
  'RESERVED',
  'PICKING',
  'SHIPPED',
]);
export const pickingTaskStatus = pgEnum('picking_task_status', [
  'PENDING',
  'IN_PROGRESS',
  'COMPLETED',
  'CHECKED',
  'CANCELED',
]);
export const priceListKind = pgEnum('price_list_kind', ['RETAIL', 'WHOLESALE', 'PROMOTIONAL']);
export const priceListStatus = pgEnum('price_list_status', ['ACTIVE', 'INACTIVE']);
export const inventoryTransferStatus = pgEnum('inventory_transfer_status', [
  'DRAFT',
  'COMPLETED',
  'CANCELED',
]);
export const documentStatus = pgEnum('document_status', ['DRAFT', 'CONFIRMED', 'CANCELED']);
export const customerKind = pgEnum('customer_kind', ['PERSON', 'COMPANY']);
export const customerStatus = pgEnum('customer_status', ['ACTIVE', 'INACTIVE', 'BLOCKED']);
export const customerTaxPayerType = pgEnum('customer_tax_payer_type', [
  'CONTRIBUTOR',
  'EXEMPT',
  'NON_CONTRIBUTOR',
]);
export const supplierStatus = pgEnum('supplier_status', ['ACTIVE', 'INACTIVE', 'BLOCKED']);
export const purchaseOrderStatus = pgEnum('purchase_order_status', [
  'DRAFT',
  'APPROVED',
  'RECEIVED',
  'CANCELED',
]);
export const productKind = pgEnum('product_kind', ['PRODUCT', 'SERVICE']);
export const productStatus = pgEnum('product_status', ['ACTIVE', 'INACTIVE']);
export const productUnit = pgEnum('product_unit', [
  'UN',
  'PC',
  'CX',
  'KG',
  'G',
  'L',
  'ML',
  'M',
  'M2',
  'M3',
]);
export const minimumStockMode = pgEnum('minimum_stock_mode', ['AUTOMATIC', 'MANUAL']);
export const inventoryStorageType = pgEnum('inventory_storage_type', [
  'GENERAL',
  'PICKING',
  'BULK',
  'RECEIVING',
  'QUARANTINE',
  'RETURNS',
  'COLD',
  'HIGH_VALUE',
]);
export const locationOccupancyMode = pgEnum('location_occupancy_mode', ['SHARED', 'EXCLUSIVE']);

export const organizations = pgTable(
  'organizations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: varchar('name', { length: 160 }).notNull(),
    slug: varchar('slug', { length: 80 }).notNull(),
    active: boolean('active').notNull().default(true),
    document: varchar('document', { length: 20 }),
    stateRegistration: varchar('state_registration', { length: 40 }),
    municipalRegistration: varchar('municipal_registration', { length: 40 }),
    taxRegime: varchar('tax_regime', { length: 32 }),
    ibsCbsEmission: boolean('ibs_cbs_emission').notNull().default(false),
    email: varchar('email', { length: 254 }),
    phone: varchar('phone', { length: 40 }),
    zipCode: varchar('zip_code', { length: 20 }),
    street: varchar('street', { length: 160 }),
    number: varchar('number', { length: 30 }),
    complement: varchar('complement', { length: 120 }),
    district: varchar('district', { length: 120 }),
    city: varchar('city', { length: 120 }),
    cityCode: varchar('city_code', { length: 7 }),
    state: varchar('state', { length: 2 }),
    pixKey: varchar('pix_key', { length: 77 }),
    pixKeyType: varchar('pix_key_type', { length: 16 }),
    bankName: varchar('bank_name', { length: 80 }),
    bankAgency: varchar('bank_agency', { length: 10 }),
    bankAccount: varchar('bank_account', { length: 20 }),
    bankAccountDigit: varchar('bank_account_digit', { length: 2 }),
    bankAccountType: varchar('bank_account_type', { length: 16 }),
    baseComputerId: varchar('base_computer_id', { length: 36 }),
    baseComputerName: varchar('base_computer_name', { length: 40 }),
    baseComputerAt: timestamp('base_computer_at', { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('organizations_slug_uq').on(table.slug),
    uniqueIndex('organizations_document_uq')
      .on(table.document)
      .where(sql`${table.document} is not null`),
    check('organizations_slug_lower_ck', sql`${table.slug} = lower(${table.slug})`),
    check(
      'organizations_base_computer_ck',
      sql`(
        (${table.baseComputerId} is null and ${table.baseComputerName} is null and ${table.baseComputerAt} is null)
        or (
          ${table.baseComputerId} ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          and ${table.baseComputerName} is not null
          and length(btrim(${table.baseComputerName})) between 2 and 40
          and ${table.baseComputerAt} is not null
        )
      )`,
    ),
  ],
);

export const branches = pgTable(
  'branches',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    name: varchar('name', { length: 160 }).notNull(),
    active: boolean('active').notNull().default(true),
    document: varchar('document', { length: 20 }),
    stateRegistration: varchar('state_registration', { length: 40 }),
    phone: varchar('phone', { length: 40 }),
    zipCode: varchar('zip_code', { length: 20 }),
    street: varchar('street', { length: 160 }),
    number: varchar('number', { length: 30 }),
    complement: varchar('complement', { length: 120 }),
    district: varchar('district', { length: 120 }),
    city: varchar('city', { length: 120 }),
    cityCode: varchar('city_code', { length: 7 }),
    state: varchar('state', { length: 2 }),
    defaultWarehouseId: uuid('default_warehouse_id'),
    fiscalEnvironment: varchar('fiscal_environment', { length: 20 })
      .notNull()
      .default('HOMOLOGATION'),
    crt: varchar('crt', { length: 1 }),
    nfeSeries: varchar('nfe_series', { length: 10 }).notNull().default('1'),
    nfceSeries: varchar('nfce_series', { length: 10 }).notNull().default('100'),
    nfceMaxAmount: numeric('nfce_max_amount', { precision: 14, scale: 2 }).notNull().default('10000'),
    nfceContingencyMaxAmount: numeric('nfce_contingency_max_amount', { precision: 14, scale: 2 })
      .notNull()
      .default('200000'),
    nfceCscId: varchar('nfce_csc_id', { length: 10 }),
    nfceCscToken: varchar('nfce_csc_token', { length: 80 }),
    nfceCancelMinutes: integer('nfce_cancel_minutes').notNull().default(30),
    nfeCancelMinutes: integer('nfe_cancel_minutes').notNull().default(1440),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('branches_org_id_uq').on(table.organizationId, table.id),
    uniqueIndex('branches_org_name_uq').on(table.organizationId, table.name),
    index('branches_org_idx').on(table.organizationId),
  ],
);

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: varchar('name', { length: 160 }).notNull(),
    email: varchar('email', { length: 254 }).notNull(),
    passwordHash: text('password_hash').notNull(),
    active: boolean('active').notNull().default(true),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('users_email_uq').on(table.email),
    check('users_email_lower_ck', sql`${table.email} = lower(${table.email})`),
  ],
);

export const platformOperators = pgTable(
  'platform_operators',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: varchar('name', { length: 160 }).notNull(),
    email: varchar('email', { length: 254 }).notNull(),
    passwordHash: text('password_hash').notNull(),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('platform_operators_email_uq').on(table.email),
    check('platform_operators_email_lower_ck', sql`${table.email} = lower(${table.email})`),
  ],
);

export const platformPlans = pgTable(
  'platform_plans',
  {
    tier: varchar('tier', { length: 16 }).primaryKey(),
    description: varchar('description', { length: 400 }).notNull().default(''),
    features: text('features').array().notNull().default(sql`'{}'::text[]`),
    monthlyPrice: numeric('monthly_price', { precision: 12, scale: 2 }),
    annualPrice: numeric('annual_price', { precision: 12, scale: 2 }),
    monthlyDiscountKind: varchar('monthly_discount_kind', { length: 8 }),
    monthlyDiscountValue: numeric('monthly_discount_value', { precision: 12, scale: 2 }),
    annualDiscountKind: varchar('annual_discount_kind', { length: 8 }),
    annualDiscountValue: numeric('annual_discount_value', { precision: 12, scale: 2 }),
    featured: boolean('featured').notNull().default(false),
    active: boolean('active').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check('platform_plans_tier_ck', sql`${table.tier} IN ('prata', 'ouro', 'diamante')`),
    uniqueIndex('platform_plans_featured_uq').on(sql`(true)`).where(sql`${table.featured}`),
  ],
);

export const platformSubscriptions = pgTable(
  'platform_subscriptions',
  {
    organizationId: uuid('organization_id')
      .primaryKey()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    planTier: varchar('plan_tier', { length: 16 })
      .notNull()
      .references(() => platformPlans.tier),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('platform_subscriptions_plan_idx').on(table.planTier)],
);

export const platformReleases = pgTable(
  'platform_releases',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    version: varchar('version', { length: 40 }).notNull(),
    notes: text('notes').notNull().default(''),
    fileName: varchar('file_name', { length: 200 }).notNull(),
    sizeBytes: bigint('size_bytes', { mode: 'number' }).notNull(),
    sha256: char('sha256', { length: 64 }).notNull(),
    storageKey: varchar('storage_key', { length: 200 }).notNull(),
    published: boolean('published').notNull().default(false),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('platform_releases_version_uq').on(table.version),
    uniqueIndex('platform_releases_published_uq').on(sql`(true)`).where(sql`${table.published}`),
    check('platform_releases_size_ck', sql`${table.sizeBytes} > 0`),
  ],
);

export const organizationRoles = pgTable(
  'organization_roles',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    name: varchar('name', { length: 80 }).notNull(),
    permissions: text('permissions').array().notNull().default(sql`'{}'::text[]`),
    isProtected: boolean('protected').notNull().default(false),
    active: boolean('active').notNull().default(true),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('organization_roles_org_name_uq').on(table.organizationId, sql`lower(${table.name})`),
    uniqueIndex('organization_roles_protected_uq')
      .on(table.organizationId)
      .where(sql`${table.isProtected}`),
    index('organization_roles_org_idx').on(table.organizationId),
    check('organization_roles_name_ck', sql`char_length(btrim(${table.name})) >= 2`),
  ],
);

export const organizationMemberships = pgTable(
  'organization_memberships',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    role: varchar('role', { length: 20 }).notNull(),
    roleId: uuid('role_id').references(() => organizationRoles.id),
    commissionPercent: numeric('commission_percent', { precision: 5, scale: 2 }),
    active: boolean('active').notNull().default(true),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('memberships_org_user_uq').on(table.organizationId, table.userId),
    index('memberships_user_idx').on(table.userId),
    index('memberships_org_idx').on(table.organizationId),
    index('memberships_role_idx').on(table.roleId),
  ],
);

export const customers = pgTable(
  'customers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    code: varchar('code', { length: 40 })
      .notNull()
      .default(sql`'C-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))`),
    kind: customerKind('kind').notNull().default('PERSON'),
    name: varchar('name', { length: 160 }).notNull(),
    tradeName: varchar('trade_name', { length: 160 }),
    document: varchar('document', { length: 40 }),
    stateRegistration: varchar('state_registration', { length: 40 }),
    municipalRegistration: varchar('municipal_registration', { length: 40 }),
    taxPayerType: customerTaxPayerType('tax_payer_type').notNull().default('NON_CONTRIBUTOR'),
    contactName: varchar('contact_name', { length: 160 }),
    email: varchar('email', { length: 254 }),
    phone: varchar('phone', { length: 40 }),
    mobile: varchar('mobile', { length: 40 }),
    birthDate: date('birth_date', { mode: 'string' }),
    zipCode: varchar('zip_code', { length: 20 }),
    street: varchar('street', { length: 160 }),
    number: varchar('number', { length: 30 }),
    complement: varchar('complement', { length: 120 }),
    district: varchar('district', { length: 120 }),
    city: varchar('city', { length: 120 }),
    cityCode: varchar('city_code', { length: 7 }),
    state: varchar('state', { length: 80 }),
    country: varchar('country', { length: 80 }).notNull().default('Brasil'),
    creditLimit: numeric('credit_limit', { precision: 19, scale: 4 }),
    paymentTermsDays: integer('payment_terms_days').notNull().default(0),
    priceListId: uuid('price_list_id'),
    notes: text('notes'),
    status: customerStatus('status').notNull().default('ACTIVE'),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('customers_org_id_uq').on(table.organizationId, table.id),
    uniqueIndex('customers_org_code_uq').on(table.organizationId, table.code),
    index('customers_org_idx').on(table.organizationId),
    uniqueIndex('customers_org_document_uq')
      .on(table.organizationId, table.document)
      .where(sql`${table.document} is not null`),
    index('customers_org_name_idx').on(table.organizationId, table.name),
    check(
      'customers_credit_limit_ck',
      sql`${table.creditLimit} is null or ${table.creditLimit} >= 0`,
    ),
    check('customers_payment_terms_days_ck', sql`${table.paymentTermsDays} >= 0`),
  ],
);

export const suppliers = pgTable(
  'suppliers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    code: varchar('code', { length: 40 })
      .notNull()
      .default(sql`'S-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))`),
    kind: customerKind('kind').notNull().default('COMPANY'),
    name: varchar('name', { length: 160 }).notNull(),
    tradeName: varchar('trade_name', { length: 160 }),
    document: varchar('document', { length: 40 }),
    stateRegistration: varchar('state_registration', { length: 40 }),
    municipalRegistration: varchar('municipal_registration', { length: 40 }),
    taxPayerType: customerTaxPayerType('tax_payer_type').notNull().default('NON_CONTRIBUTOR'),
    contactName: varchar('contact_name', { length: 160 }),
    email: varchar('email', { length: 254 }),
    phone: varchar('phone', { length: 40 }),
    mobile: varchar('mobile', { length: 40 }),
    zipCode: varchar('zip_code', { length: 20 }),
    street: varchar('street', { length: 160 }),
    number: varchar('number', { length: 30 }),
    complement: varchar('complement', { length: 120 }),
    district: varchar('district', { length: 120 }),
    city: varchar('city', { length: 120 }),
    state: varchar('state', { length: 80 }),
    country: varchar('country', { length: 80 }).notNull().default('Brasil'),
    notes: text('notes'),
    paymentTermsDays: integer('payment_terms_days').notNull().default(0),
    status: supplierStatus('status').notNull().default('ACTIVE'),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('suppliers_org_id_uq').on(table.organizationId, table.id),
    uniqueIndex('suppliers_org_code_uq').on(table.organizationId, table.code),
    uniqueIndex('suppliers_org_document_uq')
      .on(table.organizationId, table.document)
      .where(sql`${table.document} is not null`),
    index('suppliers_org_name_idx').on(table.organizationId, table.name),
    index('suppliers_org_status_idx').on(table.organizationId, table.status),
  ],
);

export const products = pgTable(
  'products',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    sku: varchar('sku', { length: 80 })
      .notNull()
      .default(sql`'P-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))`),
    barcode: varchar('barcode', { length: 80 }),
    kind: productKind('kind').notNull().default('PRODUCT'),
    name: varchar('name', { length: 160 }).notNull(),
    description: text('description'),
    category: varchar('category', { length: 120 }),
    brand: varchar('brand', { length: 120 }),
    unit: productUnit('unit').notNull().default('UN'),
    costPrice: numeric('cost_price', { precision: 19, scale: 4 }),
    price: numeric('price', { precision: 19, scale: 4 }).notNull(),
    minimumPrice: numeric('minimum_price', { precision: 19, scale: 4 }),
    wholesalePrice: numeric('wholesale_price', { precision: 19, scale: 4 }),
    maxDiscountPercent: numeric('max_discount_percent', { precision: 5, scale: 2 }),
    markupPercent: numeric('markup_percent', { precision: 7, scale: 2 }),
    wholesaleMarkupPercent: numeric('wholesale_markup_percent', { precision: 7, scale: 2 }),
    trackStock: boolean('track_stock').notNull().default(true),
    minimumStockMode: minimumStockMode('minimum_stock_mode').notNull().default('AUTOMATIC'),
    coverageDays: integer('coverage_days'),
    minimumStock: numeric('minimum_stock', { precision: 19, scale: 4 }),
    maximumStock: numeric('maximum_stock', { precision: 19, scale: 4 }),
    preferredStorageType: inventoryStorageType('preferred_storage_type'),
    preferredLocationId: uuid('preferred_location_id'),
    ncm: varchar('ncm', { length: 8 }),
    cest: varchar('cest', { length: 7 }),
    originCode: varchar('origin_code', { length: 1 }),
    taxRate: numeric('tax_rate', { precision: 7, scale: 4 }),
    cfopInternal: varchar('cfop_internal', { length: 4 }),
    cfopInterstate: varchar('cfop_interstate', { length: 4 }),
    icmsCst: varchar('icms_cst', { length: 3 }),
    icmsCsosn: varchar('icms_csosn', { length: 4 }),
    pisCst: varchar('pis_cst', { length: 2 }),
    cofinsCst: varchar('cofins_cst', { length: 2 }),
    icmsRate: numeric('icms_rate', { precision: 7, scale: 4 }),
    icmsDestinationRate: numeric('icms_destination_rate', { precision: 7, scale: 4 }),
    pisRate: numeric('pis_rate', { precision: 7, scale: 4 }),
    cofinsRate: numeric('cofins_rate', { precision: 7, scale: 4 }),
    ibsCbsCst: varchar('ibs_cbs_cst', { length: 3 }),
    cClassTrib: varchar('c_class_trib', { length: 6 }),
    grossWeight: numeric('gross_weight', { precision: 19, scale: 4 }),
    netWeight: numeric('net_weight', { precision: 19, scale: 4 }),
    dimensionsLength: numeric('dimensions_length', { precision: 19, scale: 4 }),
    dimensionsWidth: numeric('dimensions_width', { precision: 19, scale: 4 }),
    dimensionsHeight: numeric('dimensions_height', { precision: 19, scale: 4 }),
    notes: text('notes'),
    status: productStatus('status').notNull().default('ACTIVE'),
    active: boolean('active').notNull().default(true),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('products_org_id_uq').on(table.organizationId, table.id),
    uniqueIndex('products_org_sku_uq').on(table.organizationId, table.sku),
    index('products_org_idx').on(table.organizationId),
    index('products_org_barcode_idx').on(table.organizationId, table.barcode),
    index('products_org_name_idx').on(table.organizationId, table.name),
    check('products_price_ck', sql`${table.price} >= 0`),
    check('products_cost_price_ck', sql`${table.costPrice} is null or ${table.costPrice} >= 0`),
    check(
      'products_minimum_price_ck',
      sql`${table.minimumPrice} is null or (${table.minimumPrice} >= 0 and ${table.minimumPrice} <= ${table.price})`,
    ),
    check(
      'products_max_discount_percent_ck',
      sql`${table.maxDiscountPercent} is null or (${table.maxDiscountPercent} >= 0 and ${table.maxDiscountPercent} <= 100)`,
    ),
    check(
      'products_markup_percent_ck',
      sql`${table.markupPercent} is null or (${table.markupPercent} >= 0 and ${table.markupPercent} <= 9999.99)`,
    ),
    check(
      'products_wholesale_markup_percent_ck',
      sql`${table.wholesaleMarkupPercent} is null or (${table.wholesaleMarkupPercent} >= 0 and ${table.wholesaleMarkupPercent} <= 9999.99)`,
    ),
    check(
      'products_wholesale_price_ck',
      sql`${table.wholesalePrice} is null or ${table.wholesalePrice} >= 0`,
    ),
    check(
      'products_stock_limits_ck',
      sql`
    (${table.minimumStock} is null or ${table.minimumStock} >= 0)
    and (${table.maximumStock} is null or ${table.maximumStock} >= 0)
    and (${table.minimumStock} is null or ${table.maximumStock} is null or ${table.minimumStock} <= ${table.maximumStock})
  `,
    ),
    check(
      'products_tax_rate_ck',
      sql`${table.taxRate} is null or (${table.taxRate} >= 0 and ${table.taxRate} <= 100)`,
    ),
    check(
      'products_weight_ck',
      sql`
    (${table.grossWeight} is null or ${table.grossWeight} >= 0)
    and (${table.netWeight} is null or ${table.netWeight} >= 0)
    and (${table.grossWeight} is null or ${table.netWeight} is null or ${table.netWeight} <= ${table.grossWeight})
  `,
    ),
    check(
      'products_dimensions_ck',
      sql`
    (${table.dimensionsLength} is null or ${table.dimensionsLength} >= 0)
    and (${table.dimensionsWidth} is null or ${table.dimensionsWidth} >= 0)
    and (${table.dimensionsHeight} is null or ${table.dimensionsHeight} >= 0)
  `,
    ),
    check('products_status_active_ck', sql`${table.active} = (${table.status} = 'ACTIVE')`),
    check(
      'products_coverage_days_ck',
      sql`${table.coverageDays} is null or (${table.coverageDays} >= 1 and ${table.coverageDays} <= 365)`,
    ),
  ],
);

export const priceLists = pgTable(
  'price_lists',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    code: varchar('code', { length: 40 })
      .notNull()
      .default(sql`'PL-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))`),
    name: varchar('name', { length: 160 }).notNull(),
    kind: priceListKind('kind').notNull().default('RETAIL'),
    validFrom: date('valid_from', { mode: 'string' }),
    validTo: date('valid_to', { mode: 'string' }),
    isDefault: boolean('is_default').notNull().default(false),
    maxDiscountPercent: numeric('max_discount_percent', { precision: 5, scale: 2 }),
    markupPercent: numeric('markup_percent', { precision: 7, scale: 2 }),
    status: priceListStatus('status').notNull().default('ACTIVE'),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('price_lists_org_id_uq').on(table.organizationId, table.id),
    uniqueIndex('price_lists_org_code_uq').on(table.organizationId, table.code),
    uniqueIndex('price_lists_org_default_uq')
      .on(table.organizationId)
      .where(sql`${table.isDefault}`),
    index('price_lists_org_status_idx').on(table.organizationId, table.status),
    check(
      'price_lists_validity_ck',
      sql`${table.validFrom} is null or ${table.validTo} is null or ${table.validFrom} <= ${table.validTo}`,
    ),
    check(
      'price_lists_max_discount_percent_ck',
      sql`${table.maxDiscountPercent} is null or (${table.maxDiscountPercent} >= 0 and ${table.maxDiscountPercent} <= 100)`,
    ),
    check(
      'price_lists_markup_percent_ck',
      sql`${table.markupPercent} is null or (${table.markupPercent} >= 0 and ${table.markupPercent} <= 9999.99)`,
    ),
  ],
);

export const priceListItems = pgTable(
  'price_list_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    priceListId: uuid('price_list_id').notNull(),
    productId: uuid('product_id').notNull(),
    price: numeric('price', { precision: 19, scale: 4 }).notNull(),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('price_list_items_org_list_product_uq').on(
      table.organizationId,
      table.priceListId,
      table.productId,
    ),
    index('price_list_items_list_idx').on(table.organizationId, table.priceListId),
    foreignKey({
      name: 'price_list_items_list_tenant_fk',
      columns: [table.organizationId, table.priceListId],
      foreignColumns: [priceLists.organizationId, priceLists.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'price_list_items_product_tenant_fk',
      columns: [table.organizationId, table.productId],
      foreignColumns: [products.organizationId, products.id],
    }),
    check('price_list_items_price_ck', sql`${table.price} >= 0`),
  ],
);

export const warehouses = pgTable(
  'warehouses',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    branchId: uuid('branch_id').notNull(),
    name: varchar('name', { length: 160 }).notNull(),
    code: varchar('code', { length: 40 }),
    description: varchar('description', { length: 500 }),
    zipCode: varchar('zip_code', { length: 8 }),
    street: varchar('street', { length: 160 }),
    number: varchar('number', { length: 20 }),
    complement: varchar('complement', { length: 80 }),
    district: varchar('district', { length: 80 }),
    city: varchar('city', { length: 80 }),
    state: varchar('state', { length: 2 }),
    contactName: varchar('contact_name', { length: 120 }),
    phone: varchar('phone', { length: 20 }),
    notes: text('notes'),
    active: boolean('active').notNull().default(true),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('warehouses_org_id_uq').on(table.organizationId, table.id),
    uniqueIndex('warehouses_org_name_uq').on(table.organizationId, table.name),
    index('warehouses_org_idx').on(table.organizationId),
    foreignKey({
      name: 'warehouses_branch_tenant_fk',
      columns: [table.organizationId, table.branchId],
      foreignColumns: [branches.organizationId, branches.id],
    }),
  ],
);

export const warehouseLocations = pgTable(
  'warehouse_locations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    warehouseId: uuid('warehouse_id').notNull(),
    code: varchar('code', { length: 40 }).notNull(),
    name: varchar('name', { length: 160 }).notNull(),
    storageType: inventoryStorageType('storage_type').notNull().default('GENERAL'),
    occupancyMode: locationOccupancyMode('occupancy_mode').notNull().default('SHARED'),
    capacityQuantity: numeric('capacity_quantity', { precision: 19, scale: 4 }),
    aisle: varchar('aisle', { length: 40 }),
    rack: varchar('rack', { length: 40 }),
    shelf: varchar('shelf', { length: 40 }),
    bin: varchar('bin', { length: 40 }),
    isDefault: boolean('is_default').notNull().default(false),
    active: boolean('active').notNull().default(true),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('warehouse_locations_org_id_uq').on(table.organizationId, table.id),
    uniqueIndex('warehouse_locations_org_wh_id_uq').on(
      table.organizationId,
      table.warehouseId,
      table.id,
    ),
    uniqueIndex('warehouse_locations_org_wh_code_uq').on(
      table.organizationId,
      table.warehouseId,
      table.code,
    ),
    uniqueIndex('warehouse_locations_org_wh_default_uq')
      .on(table.organizationId, table.warehouseId)
      .where(sql`${table.isDefault}`),
    index('warehouse_locations_org_wh_idx').on(table.organizationId, table.warehouseId),
    check(
      'warehouse_locations_capacity_quantity_ck',
      sql`${table.capacityQuantity} is null or ${table.capacityQuantity} > 0`,
    ),
    foreignKey({
      name: 'warehouse_locations_warehouse_tenant_fk',
      columns: [table.organizationId, table.warehouseId],
      foreignColumns: [warehouses.organizationId, warehouses.id],
    }),
  ],
);

export const stockBalances = pgTable(
  'stock_balances',
  {
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    warehouseId: uuid('warehouse_id').notNull(),
    productId: uuid('product_id').notNull(),
    locationId: uuid('location_id'),
    quantity: numeric('quantity', { precision: 19, scale: 4 }).notNull().default('0'),
    reservedQuantity: numeric('reserved_quantity', { precision: 19, scale: 4 })
      .notNull()
      .default('0'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({
      name: 'stock_balances_pk',
      columns: [table.organizationId, table.warehouseId, table.productId],
    }),
    foreignKey({
      name: 'stock_balances_warehouse_tenant_fk',
      columns: [table.organizationId, table.warehouseId],
      foreignColumns: [warehouses.organizationId, warehouses.id],
    }),
    foreignKey({
      name: 'stock_balances_product_tenant_fk',
      columns: [table.organizationId, table.productId],
      foreignColumns: [products.organizationId, products.id],
    }),
    foreignKey({
      name: 'stock_balances_location_tenant_fk',
      columns: [table.organizationId, table.warehouseId, table.locationId],
      foreignColumns: [
        warehouseLocations.organizationId,
        warehouseLocations.warehouseId,
        warehouseLocations.id,
      ],
    }),
    check('stock_balances_non_negative_ck', sql`${table.quantity} >= 0`),
    check(
      'stock_balances_reserved_ck',
      sql`${table.reservedQuantity} >= 0 and ${table.reservedQuantity} <= ${table.quantity}`,
    ),
  ],
);

export const inventoryMovements = pgTable(
  'inventory_movements',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    warehouseId: uuid('warehouse_id').notNull(),
    productId: uuid('product_id').notNull(),
    locationId: uuid('location_id'),
    lotCode: varchar('lot_code', { length: 80 }),
    expiresOn: date('expires_on', { mode: 'string' }),
    type: movementType('type').notNull(),
    quantity: numeric('quantity', { precision: 19, scale: 4 }).notNull(),
    idempotencyKey: varchar('idempotency_key', { length: 120 }).notNull(),
    reason: varchar('reason', { length: 240 }).notNull(),
    referenceId: uuid('reference_id'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('inventory_movements_org_key_uq').on(table.organizationId, table.idempotencyKey),
    index('inventory_movements_org_product_idx').on(
      table.organizationId,
      table.productId,
      table.createdAt,
    ),
    foreignKey({
      name: 'inventory_movements_warehouse_tenant_fk',
      columns: [table.organizationId, table.warehouseId],
      foreignColumns: [warehouses.organizationId, warehouses.id],
    }),
    foreignKey({
      name: 'inventory_movements_product_tenant_fk',
      columns: [table.organizationId, table.productId],
      foreignColumns: [products.organizationId, products.id],
    }),
    foreignKey({
      name: 'inventory_movements_location_tenant_fk',
      columns: [table.organizationId, table.warehouseId, table.locationId],
      foreignColumns: [
        warehouseLocations.organizationId,
        warehouseLocations.warehouseId,
        warehouseLocations.id,
      ],
    }),
    check('inventory_movements_quantity_ck', sql`${table.quantity} <> 0`),
    check(
      'inventory_movements_lot_code_ck',
      sql`${table.lotCode} is null or length(btrim(${table.lotCode})) > 0`,
    ),
  ],
);

export const stockPositions = pgTable(
  'stock_positions',
  {
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    warehouseId: uuid('warehouse_id').notNull(),
    productId: uuid('product_id').notNull(),
    locationId: uuid('location_id').notNull(),
    lotCode: varchar('lot_code', { length: 80 }).notNull().default(''),
    expiresOn: date('expires_on', { mode: 'string' }),
    quantity: numeric('quantity', { precision: 19, scale: 4 }).notNull().default('0'),
    receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({
      name: 'stock_positions_pk',
      columns: [
        table.organizationId,
        table.warehouseId,
        table.productId,
        table.locationId,
        table.lotCode,
      ],
    }),
    index('stock_positions_org_wh_product_idx').on(
      table.organizationId,
      table.warehouseId,
      table.productId,
    ),
    foreignKey({
      name: 'stock_positions_balance_fk',
      columns: [table.organizationId, table.warehouseId, table.productId],
      foreignColumns: [stockBalances.organizationId, stockBalances.warehouseId, stockBalances.productId],
    }),
    foreignKey({
      name: 'stock_positions_location_fk',
      columns: [table.organizationId, table.warehouseId, table.locationId],
      foreignColumns: [
        warehouseLocations.organizationId,
        warehouseLocations.warehouseId,
        warehouseLocations.id,
      ],
    }),
    check('stock_positions_quantity_ck', sql`${table.quantity} >= 0`),
    check(
      'stock_positions_lot_code_ck',
      sql`${table.lotCode} = '' or length(btrim(${table.lotCode})) > 0`,
    ),
  ],
);

export const salesOrders = pgTable(
  'sales_orders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    number: varchar('number', { length: 40 }).notNull(),
    warehouseId: uuid('warehouse_id').notNull(),
    branchId: uuid('branch_id'),
    customerId: uuid('customer_id'),
    sellerUserId: uuid('seller_user_id').references(() => users.id),
    priceListId: uuid('price_list_id'),
    status: salesOrderStatus('status').notNull().default('DRAFT'),
    channel: varchar('channel', { length: 20 }).notNull().default('ORDER'),
    paymentMode: varchar('payment_mode', { length: 20 }).notNull().default('CREDIT'),
    fiscalStatus: varchar('fiscal_status', { length: 20 }).notNull().default('NONE'),
    reserved: boolean('reserved').notNull().default(false),
    idempotencyKey: varchar('idempotency_key', { length: 120 }).notNull(),
    notes: text('notes'),
    carrierName: varchar('carrier_name', { length: 160 }),
    freightAmount: numeric('freight_amount', { precision: 19, scale: 4 }).notNull().default('0'),
    changeAmount: numeric('change_amount', { precision: 19, scale: 4 }).notNull().default('0'),
    installmentCount: integer('installment_count').notNull().default(1),
    cashSessionId: uuid('cash_session_id'),
    total: numeric('total', { precision: 19, scale: 4 }).notNull().default('0'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
    canceledBy: uuid('canceled_by').references(() => users.id),
    canceledAt: timestamp('canceled_at', { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('sales_orders_org_id_uq').on(table.organizationId, table.id),
    uniqueIndex('sales_orders_org_key_uq').on(table.organizationId, table.idempotencyKey),
    index('sales_orders_org_status_idx').on(table.organizationId, table.status),
    index('sales_orders_org_customer_status_idx').on(
      table.organizationId,
      table.customerId,
      table.status,
    ),
    foreignKey({
      name: 'sales_orders_warehouse_tenant_fk',
      columns: [table.organizationId, table.warehouseId],
      foreignColumns: [warehouses.organizationId, warehouses.id],
    }),
    foreignKey({
      name: 'sales_orders_customer_tenant_fk',
      columns: [table.organizationId, table.customerId],
      foreignColumns: [customers.organizationId, customers.id],
    }),
    foreignKey({
      name: 'sales_orders_price_list_tenant_fk',
      columns: [table.organizationId, table.priceListId],
      foreignColumns: [priceLists.organizationId, priceLists.id],
    }),
    check('sales_orders_total_ck', sql`${table.total} >= 0`),
  ],
);

export const salesOrderItems = pgTable(
  'sales_order_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    salesOrderId: uuid('sales_order_id').notNull(),
    productId: uuid('product_id').notNull(),
    quantity: numeric('quantity', { precision: 19, scale: 4 }).notNull(),
    unitPrice: numeric('unit_price', { precision: 19, scale: 4 }).notNull(),
    listUnitPrice: numeric('list_unit_price', { precision: 19, scale: 4 }).notNull(),
    discountAmount: numeric('discount_amount', { precision: 19, scale: 4 }).notNull().default('0'),
    packageId: uuid('package_id'),
    packageQuantity: numeric('package_quantity', { precision: 19, scale: 4 }),
    lineTotal: numeric('line_total', { precision: 19, scale: 4 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('sales_order_items_org_order_product_uq').on(
      table.organizationId,
      table.salesOrderId,
      table.productId,
    ),
    index('sales_order_items_order_idx').on(table.organizationId, table.salesOrderId),
    foreignKey({
      name: 'sales_order_items_order_tenant_fk',
      columns: [table.organizationId, table.salesOrderId],
      foreignColumns: [salesOrders.organizationId, salesOrders.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'sales_order_items_product_tenant_fk',
      columns: [table.organizationId, table.productId],
      foreignColumns: [products.organizationId, products.id],
    }),
    check('sales_order_items_quantity_ck', sql`${table.quantity} > 0`),
    check('sales_order_items_price_ck', sql`${table.unitPrice} >= 0 and ${table.lineTotal} >= 0`),
  ],
);

export const purchaseOrders = pgTable(
  'purchase_orders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    number: varchar('number', { length: 40 })
      .notNull()
      .default(sql`'PO-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))`),
    supplierId: uuid('supplier_id').notNull(),
    warehouseId: uuid('warehouse_id').notNull(),
    status: purchaseOrderStatus('status').notNull().default('DRAFT'),
    idempotencyKey: varchar('idempotency_key', { length: 120 }).notNull(),
    total: numeric('total', { precision: 19, scale: 4 }).notNull().default('0'),
    notes: text('notes'),
    nfeAccessKey: varchar('nfe_access_key', { length: 44 }),
    nfeNumber: varchar('nfe_number', { length: 20 }),
    nfeSeries: varchar('nfe_series', { length: 10 }),
    nfeIssuedAt: timestamp('nfe_issued_at', { withTimezone: true }),
    nfeXmlSha256: varchar('nfe_xml_sha256', { length: 64 }),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    approvedBy: uuid('approved_by').references(() => users.id),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    receivedBy: uuid('received_by').references(() => users.id),
    receivedAt: timestamp('received_at', { withTimezone: true }),
    canceledBy: uuid('canceled_by').references(() => users.id),
    canceledAt: timestamp('canceled_at', { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('purchase_orders_org_id_uq').on(table.organizationId, table.id),
    uniqueIndex('purchase_orders_org_number_uq').on(table.organizationId, table.number),
    uniqueIndex('purchase_orders_org_key_uq').on(table.organizationId, table.idempotencyKey),
    index('purchase_orders_org_status_idx').on(table.organizationId, table.status),
    index('purchase_orders_org_supplier_idx').on(table.organizationId, table.supplierId),
    uniqueIndex('purchase_orders_org_nfe_key_uq')
      .on(table.organizationId, table.nfeAccessKey)
      .where(sql`${table.nfeAccessKey} is not null`),
    foreignKey({
      name: 'purchase_orders_supplier_tenant_fk',
      columns: [table.organizationId, table.supplierId],
      foreignColumns: [suppliers.organizationId, suppliers.id],
    }),
    foreignKey({
      name: 'purchase_orders_warehouse_tenant_fk',
      columns: [table.organizationId, table.warehouseId],
      foreignColumns: [warehouses.organizationId, warehouses.id],
    }),
    check('purchase_orders_total_ck', sql`${table.total} >= 0`),
  ],
);

export const purchaseOrderItems = pgTable(
  'purchase_order_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    purchaseOrderId: uuid('purchase_order_id').notNull(),
    productId: uuid('product_id').notNull(),
    quantity: numeric('quantity', { precision: 19, scale: 4 }).notNull(),
    unitCost: numeric('unit_cost', { precision: 19, scale: 4 }).notNull(),
    lineTotal: numeric('line_total', { precision: 19, scale: 4 }).notNull(),
    lotCode: varchar('lot_code', { length: 80 }),
    expiresOn: date('expires_on', { mode: 'string' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('purchase_order_items_org_order_product_uq').on(
      table.organizationId,
      table.purchaseOrderId,
      table.productId,
    ),
    index('purchase_order_items_order_idx').on(table.organizationId, table.purchaseOrderId),
    foreignKey({
      name: 'purchase_order_items_order_tenant_fk',
      columns: [table.organizationId, table.purchaseOrderId],
      foreignColumns: [purchaseOrders.organizationId, purchaseOrders.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'purchase_order_items_product_tenant_fk',
      columns: [table.organizationId, table.productId],
      foreignColumns: [products.organizationId, products.id],
    }),
    check('purchase_order_items_quantity_ck', sql`${table.quantity} > 0`),
    check('purchase_order_items_cost_ck', sql`${table.unitCost} >= 0 and ${table.lineTotal} >= 0`),
    check(
      'purchase_order_items_lot_code_ck',
      sql`${table.lotCode} is null or length(btrim(${table.lotCode})) > 0`,
    ),
  ],
);

export const inventoryTransfers = pgTable(
  'inventory_transfers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    number: varchar('number', { length: 40 })
      .notNull()
      .default(sql`'TR-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))`),
    fromWarehouseId: uuid('from_warehouse_id').notNull(),
    toWarehouseId: uuid('to_warehouse_id').notNull(),
    status: inventoryTransferStatus('status').notNull().default('DRAFT'),
    idempotencyKey: varchar('idempotency_key', { length: 120 }).notNull(),
    notes: text('notes'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    completedBy: uuid('completed_by').references(() => users.id),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    canceledBy: uuid('canceled_by').references(() => users.id),
    canceledAt: timestamp('canceled_at', { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('inventory_transfers_org_id_uq').on(table.organizationId, table.id),
    uniqueIndex('inventory_transfers_org_number_uq').on(table.organizationId, table.number),
    uniqueIndex('inventory_transfers_org_key_uq').on(table.organizationId, table.idempotencyKey),
    index('inventory_transfers_org_status_idx').on(table.organizationId, table.status),
    foreignKey({
      name: 'inventory_transfers_from_warehouse_fk',
      columns: [table.organizationId, table.fromWarehouseId],
      foreignColumns: [warehouses.organizationId, warehouses.id],
    }),
    foreignKey({
      name: 'inventory_transfers_to_warehouse_fk',
      columns: [table.organizationId, table.toWarehouseId],
      foreignColumns: [warehouses.organizationId, warehouses.id],
    }),
    check(
      'inventory_transfers_distinct_warehouses_ck',
      sql`${table.fromWarehouseId} <> ${table.toWarehouseId}`,
    ),
  ],
);

export const inventoryTransferItems = pgTable(
  'inventory_transfer_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    transferId: uuid('transfer_id').notNull(),
    productId: uuid('product_id').notNull(),
    quantity: numeric('quantity', { precision: 19, scale: 4 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('inventory_transfer_items_org_transfer_product_uq').on(
      table.organizationId,
      table.transferId,
      table.productId,
    ),
    index('inventory_transfer_items_transfer_idx').on(table.organizationId, table.transferId),
    foreignKey({
      name: 'inventory_transfer_items_transfer_tenant_fk',
      columns: [table.organizationId, table.transferId],
      foreignColumns: [inventoryTransfers.organizationId, inventoryTransfers.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'inventory_transfer_items_product_tenant_fk',
      columns: [table.organizationId, table.productId],
      foreignColumns: [products.organizationId, products.id],
    }),
    check('inventory_transfer_items_quantity_ck', sql`${table.quantity} > 0`),
  ],
);

export const salesReturns = pgTable(
  'sales_returns',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    number: varchar('number', { length: 40 })
      .notNull()
      .default(sql`'SR-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))`),
    salesOrderId: uuid('sales_order_id').notNull(),
    warehouseId: uuid('warehouse_id').notNull(),
    status: documentStatus('status').notNull().default('DRAFT'),
    idempotencyKey: varchar('idempotency_key', { length: 120 }).notNull(),
    total: numeric('total', { precision: 19, scale: 4 }).notNull().default('0'),
    notes: text('notes'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    confirmedBy: uuid('confirmed_by').references(() => users.id),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
    canceledBy: uuid('canceled_by').references(() => users.id),
    canceledAt: timestamp('canceled_at', { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('sales_returns_org_id_uq').on(table.organizationId, table.id),
    uniqueIndex('sales_returns_org_number_uq').on(table.organizationId, table.number),
    uniqueIndex('sales_returns_org_key_uq').on(table.organizationId, table.idempotencyKey),
    index('sales_returns_org_status_idx').on(table.organizationId, table.status),
    index('sales_returns_org_order_idx').on(table.organizationId, table.salesOrderId),
    foreignKey({
      name: 'sales_returns_order_tenant_fk',
      columns: [table.organizationId, table.salesOrderId],
      foreignColumns: [salesOrders.organizationId, salesOrders.id],
    }),
    foreignKey({
      name: 'sales_returns_warehouse_tenant_fk',
      columns: [table.organizationId, table.warehouseId],
      foreignColumns: [warehouses.organizationId, warehouses.id],
    }),
    check('sales_returns_total_ck', sql`${table.total} >= 0`),
  ],
);

export const salesReturnItems = pgTable(
  'sales_return_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    salesReturnId: uuid('sales_return_id').notNull(),
    productId: uuid('product_id').notNull(),
    quantity: numeric('quantity', { precision: 19, scale: 4 }).notNull(),
    unitPrice: numeric('unit_price', { precision: 19, scale: 4 }).notNull(),
    lineTotal: numeric('line_total', { precision: 19, scale: 4 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('sales_return_items_org_return_product_uq').on(
      table.organizationId,
      table.salesReturnId,
      table.productId,
    ),
    index('sales_return_items_return_idx').on(table.organizationId, table.salesReturnId),
    foreignKey({
      name: 'sales_return_items_return_tenant_fk',
      columns: [table.organizationId, table.salesReturnId],
      foreignColumns: [salesReturns.organizationId, salesReturns.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'sales_return_items_product_tenant_fk',
      columns: [table.organizationId, table.productId],
      foreignColumns: [products.organizationId, products.id],
    }),
    check('sales_return_items_quantity_ck', sql`${table.quantity} > 0`),
    check('sales_return_items_price_ck', sql`${table.unitPrice} >= 0 and ${table.lineTotal} >= 0`),
  ],
);

export const purchaseReturns = pgTable(
  'purchase_returns',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    number: varchar('number', { length: 40 })
      .notNull()
      .default(sql`'PR-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))`),
    purchaseOrderId: uuid('purchase_order_id').notNull(),
    warehouseId: uuid('warehouse_id').notNull(),
    status: documentStatus('status').notNull().default('DRAFT'),
    idempotencyKey: varchar('idempotency_key', { length: 120 }).notNull(),
    total: numeric('total', { precision: 19, scale: 4 }).notNull().default('0'),
    notes: text('notes'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    confirmedBy: uuid('confirmed_by').references(() => users.id),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
    canceledBy: uuid('canceled_by').references(() => users.id),
    canceledAt: timestamp('canceled_at', { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('purchase_returns_org_id_uq').on(table.organizationId, table.id),
    uniqueIndex('purchase_returns_org_number_uq').on(table.organizationId, table.number),
    uniqueIndex('purchase_returns_org_key_uq').on(table.organizationId, table.idempotencyKey),
    index('purchase_returns_org_status_idx').on(table.organizationId, table.status),
    index('purchase_returns_org_order_idx').on(table.organizationId, table.purchaseOrderId),
    foreignKey({
      name: 'purchase_returns_order_tenant_fk',
      columns: [table.organizationId, table.purchaseOrderId],
      foreignColumns: [purchaseOrders.organizationId, purchaseOrders.id],
    }),
    foreignKey({
      name: 'purchase_returns_warehouse_tenant_fk',
      columns: [table.organizationId, table.warehouseId],
      foreignColumns: [warehouses.organizationId, warehouses.id],
    }),
    check('purchase_returns_total_ck', sql`${table.total} >= 0`),
  ],
);

export const purchaseReturnItems = pgTable(
  'purchase_return_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    purchaseReturnId: uuid('purchase_return_id').notNull(),
    productId: uuid('product_id').notNull(),
    quantity: numeric('quantity', { precision: 19, scale: 4 }).notNull(),
    unitCost: numeric('unit_cost', { precision: 19, scale: 4 }).notNull(),
    lineTotal: numeric('line_total', { precision: 19, scale: 4 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('purchase_return_items_org_return_product_uq').on(
      table.organizationId,
      table.purchaseReturnId,
      table.productId,
    ),
    index('purchase_return_items_return_idx').on(table.organizationId, table.purchaseReturnId),
    foreignKey({
      name: 'purchase_return_items_return_tenant_fk',
      columns: [table.organizationId, table.purchaseReturnId],
      foreignColumns: [purchaseReturns.organizationId, purchaseReturns.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'purchase_return_items_product_tenant_fk',
      columns: [table.organizationId, table.productId],
      foreignColumns: [products.organizationId, products.id],
    }),
    check('purchase_return_items_quantity_ck', sql`${table.quantity} > 0`),
    check('purchase_return_items_cost_ck', sql`${table.unitCost} >= 0 and ${table.lineTotal} >= 0`),
  ],
);

export const pickingTasks = pgTable(
  'picking_tasks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    number: varchar('number', { length: 40 })
      .notNull()
      .default(sql`'PT-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))`),
    salesOrderId: uuid('sales_order_id').notNull(),
    warehouseId: uuid('warehouse_id').notNull(),
    status: pickingTaskStatus('status').notNull().default('PENDING'),
    assignedTo: uuid('assigned_to').references(() => users.id),
    assignedAt: timestamp('assigned_at', { withTimezone: true }),
    startedAt: timestamp('started_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    checkedAt: timestamp('checked_at', { withTimezone: true }),
    canceledAt: timestamp('canceled_at', { withTimezone: true }),
    notes: text('notes'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('picking_tasks_org_id_uq').on(table.organizationId, table.id),
    uniqueIndex('picking_tasks_org_number_uq').on(table.organizationId, table.number),
    index('picking_tasks_org_status_idx').on(table.organizationId, table.status),
    index('picking_tasks_org_order_idx').on(table.organizationId, table.salesOrderId),
    index('picking_tasks_assigned_to_idx')
      .on(table.organizationId, table.assignedTo)
      .where(sql`${table.assignedTo} is not null`),
    foreignKey({
      name: 'picking_tasks_order_tenant_fk',
      columns: [table.organizationId, table.salesOrderId],
      foreignColumns: [salesOrders.organizationId, salesOrders.id],
    }),
    foreignKey({
      name: 'picking_tasks_warehouse_tenant_fk',
      columns: [table.organizationId, table.warehouseId],
      foreignColumns: [warehouses.organizationId, warehouses.id],
    }),
  ],
);

export const pickingTaskItems = pgTable(
  'picking_task_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    pickingTaskId: uuid('picking_task_id').notNull(),
    productId: uuid('product_id').notNull(),
    locationId: uuid('location_id'),
    lotCode: varchar('lot_code', { length: 80 }).notNull().default(''),
    expiresOn: date('expires_on', { mode: 'string' }),
    requestedQuantity: numeric('requested_quantity', { precision: 19, scale: 4 }).notNull(),
    pickedQuantity: numeric('picked_quantity', { precision: 19, scale: 4 }).notNull().default('0'),
    checkedQuantity: numeric('checked_quantity', { precision: 19, scale: 4 })
      .notNull()
      .default('0'),
    sku: varchar('sku', { length: 100 }),
    ean: varchar('ean', { length: 80 }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('picking_task_items_org_task_place_uq').on(
      table.organizationId,
      table.pickingTaskId,
      table.productId,
      table.locationId,
      table.lotCode,
    ),
    check(
      'picking_task_items_lot_code_ck',
      sql`${table.lotCode} = '' or length(btrim(${table.lotCode})) > 0`,
    ),
    index('picking_task_items_task_idx').on(table.organizationId, table.pickingTaskId),
    foreignKey({
      name: 'picking_task_items_task_tenant_fk',
      columns: [table.organizationId, table.pickingTaskId],
      foreignColumns: [pickingTasks.organizationId, pickingTasks.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'picking_task_items_product_tenant_fk',
      columns: [table.organizationId, table.productId],
      foreignColumns: [products.organizationId, products.id],
    }),
    foreignKey({
      name: 'picking_task_items_location_tenant_fk',
      columns: [table.organizationId, table.locationId],
      foreignColumns: [warehouseLocations.organizationId, warehouseLocations.id],
    }),
    check('picking_task_items_requested_quantity_ck', sql`${table.requestedQuantity} > 0`),
    check(
      'picking_task_items_picked_quantity_ck',
      sql`${table.pickedQuantity} >= 0 and ${table.pickedQuantity} <= ${table.requestedQuantity} * 1.1`,
    ),
  ],
);

export const shipments = pgTable(
  'shipments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    number: varchar('number', { length: 40 })
      .notNull()
      .default(sql`'SH-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))`),
    salesOrderId: uuid('sales_order_id').notNull(),
    pickingTaskId: uuid('picking_task_id').notNull(),
    warehouseId: uuid('warehouse_id').notNull(),
    shippedAt: timestamp('shipped_at', { withTimezone: true }).notNull().defaultNow(),
    shippedBy: uuid('shipped_by')
      .notNull()
      .references(() => users.id),
    trackingCode: varchar('tracking_code', { length: 100 }),
    carrierName: varchar('carrier_name', { length: 160 }),
    notes: text('notes'),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('shipments_org_id_uq').on(table.organizationId, table.id),
    uniqueIndex('shipments_org_number_uq').on(table.organizationId, table.number),
    index('shipments_org_order_idx').on(table.organizationId, table.salesOrderId),
    index('shipments_org_task_idx').on(table.organizationId, table.pickingTaskId),
    index('shipments_org_shipped_at_idx').on(table.organizationId, table.shippedAt),
    foreignKey({
      name: 'shipments_order_tenant_fk',
      columns: [table.organizationId, table.salesOrderId],
      foreignColumns: [salesOrders.organizationId, salesOrders.id],
    }),
    foreignKey({
      name: 'shipments_task_tenant_fk',
      columns: [table.organizationId, table.pickingTaskId],
      foreignColumns: [pickingTasks.organizationId, pickingTasks.id],
    }),
    foreignKey({
      name: 'shipments_warehouse_tenant_fk',
      columns: [table.organizationId, table.warehouseId],
      foreignColumns: [warehouses.organizationId, warehouses.id],
    }),
  ],
);

export const salesOrderSequences = pgTable('sales_order_sequences', {
  organizationId: uuid('organization_id')
    .primaryKey()
    .references(() => organizations.id),
  lastNumber: integer('last_number').notNull(),
});

export const productPackages = pgTable(
  'product_packages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    productId: uuid('product_id').notNull(),
    name: varchar('name', { length: 80 }).notNull(),
    factor: numeric('factor', { precision: 19, scale: 4 }).notNull(),
    barcode: varchar('barcode', { length: 80 }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('product_packages_org_id_uq').on(table.organizationId, table.id),
    uniqueIndex('product_packages_org_product_name_uq').on(
      table.organizationId,
      table.productId,
      table.name,
    ),
  ],
);

export const priceQuantityBreaks = pgTable(
  'price_quantity_breaks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    priceListId: uuid('price_list_id').notNull(),
    productId: uuid('product_id').notNull(),
    minQuantity: numeric('min_quantity', { precision: 19, scale: 4 }).notNull(),
    price: numeric('price', { precision: 19, scale: 4 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('price_quantity_breaks_org_id_uq').on(table.organizationId, table.id)],
);

export const cashRegisters = pgTable(
  'cash_registers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    branchId: uuid('branch_id').notNull(),
    warehouseId: uuid('warehouse_id').notNull(),
    name: varchar('name', { length: 80 }).notNull(),
    active: boolean('active').notNull().default(true),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('cash_registers_org_id_uq').on(table.organizationId, table.id),
    uniqueIndex('cash_registers_org_name_uq').on(table.organizationId, table.name),
  ],
);

export const cashSessions = pgTable(
  'cash_sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    registerId: uuid('register_id').notNull(),
    openedBy: uuid('opened_by')
      .notNull()
      .references(() => users.id),
    status: varchar('status', { length: 20 }).notNull().default('OPEN'),
    openingAmount: numeric('opening_amount', { precision: 19, scale: 4 }).notNull(),
    expectedCash: numeric('expected_cash', { precision: 19, scale: 4 }),
    countedCash: numeric('counted_cash', { precision: 19, scale: 4 }),
    differenceCash: numeric('difference_cash', { precision: 19, scale: 4 }),
    idempotencyKey: varchar('idempotency_key', { length: 120 }).notNull(),
    openedAt: timestamp('opened_at', { withTimezone: true }).notNull().defaultNow(),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    closedBy: uuid('closed_by').references(() => users.id),
  },
  (table) => [
    uniqueIndex('cash_sessions_org_id_uq').on(table.organizationId, table.id),
    uniqueIndex('cash_sessions_org_key_uq').on(table.organizationId, table.idempotencyKey),
  ],
);

export const cashMovements = pgTable('cash_movements', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id),
  sessionId: uuid('session_id').notNull(),
  kind: varchar('kind', { length: 20 }).notNull(),
  amount: numeric('amount', { precision: 19, scale: 4 }).notNull(),
  reason: varchar('reason', { length: 200 }).notNull(),
  createdBy: uuid('created_by')
    .notNull()
    .references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const salePayments = pgTable('sale_payments', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id),
  salesOrderId: uuid('sales_order_id').notNull(),
  cashSessionId: uuid('cash_session_id'),
  method: varchar('method', { length: 20 }).notNull(),
  amount: numeric('amount', { precision: 19, scale: 4 }).notNull(),
  voucherId: uuid('voucher_id'),
  authorizationCode: varchar('authorization_code', { length: 40 }),
  createdBy: uuid('created_by')
    .notNull()
    .references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const storeVouchers = pgTable(
  'store_vouchers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    code: varchar('code', { length: 40 }).notNull(),
    customerId: uuid('customer_id'),
    salesReturnId: uuid('sales_return_id'),
    amount: numeric('amount', { precision: 19, scale: 4 }).notNull(),
    balance: numeric('balance', { precision: 19, scale: 4 }).notNull(),
    status: varchar('status', { length: 20 }).notNull().default('OPEN'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('store_vouchers_org_id_uq').on(table.organizationId, table.id),
    uniqueIndex('store_vouchers_org_code_uq').on(table.organizationId, table.code),
  ],
);

export const fiscalCertificates = pgTable(
  'fiscal_certificates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    branchId: uuid('branch_id').notNull(),
    pfxSealed: text('pfx_sealed').notNull(),
    passwordSealed: text('password_sealed').notNull(),
    kind: varchar('kind', { length: 2 }).notNull().default('A1'),
    keyMode: varchar('key_mode', { length: 16 }).notNull().default('FILE'),
    subject: text('subject').notNull(),
    notAfter: timestamp('not_after', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('fiscal_certificates_org_id_uq').on(table.organizationId, table.id),
    uniqueIndex('fiscal_certificates_branch_uq').on(table.organizationId, table.branchId),
  ],
);

export const fiscalDocuments = pgTable(
  'fiscal_documents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    branchId: uuid('branch_id').notNull(),
    salesOrderId: uuid('sales_order_id'),
    purchaseOrderId: uuid('purchase_order_id'),
    purpose: varchar('purpose', { length: 20 }).notNull().default('SALE'),
    referencedAccessKey: varchar('referenced_access_key', { length: 44 }),
    salesReturnId: uuid('sales_return_id'),
    purchaseReturnId: uuid('purchase_return_id'),
    kind: varchar('kind', { length: 10 }).notNull(),
    status: varchar('status', { length: 20 }).notNull().default('DRAFT'),
    environment: varchar('environment', { length: 20 }).notNull(),
    series: varchar('series', { length: 10 }).notNull(),
    number: integer('number'),
    accessKey: varchar('access_key', { length: 44 }),
    providerProtocol: varchar('provider_protocol', { length: 60 }),
    cancelProtocol: varchar('cancel_protocol', { length: 60 }),
    signedXml: text('signed_xml'),
    rejectionReason: text('rejection_reason'),
    payload: jsonb('payload').notNull().default({}),
    taxBaseTotal: numeric('tax_base_total', { precision: 19, scale: 2 }),
    icmsTotal: numeric('icms_total', { precision: 19, scale: 2 }),
    pisTotal: numeric('pis_total', { precision: 19, scale: 2 }),
    cofinsTotal: numeric('cofins_total', { precision: 19, scale: 2 }),
    ibsCbsBaseTotal: numeric('ibs_cbs_base_total', { precision: 19, scale: 2 }),
    ibsUfTotal: numeric('ibs_uf_total', { precision: 19, scale: 2 }),
    ibsMunTotal: numeric('ibs_mun_total', { precision: 19, scale: 2 }),
    cbsTotal: numeric('cbs_total', { precision: 19, scale: 2 }),
    idempotencyKey: varchar('idempotency_key', { length: 120 }).notNull(),
    authorizedAt: timestamp('authorized_at', { withTimezone: true }),
    canceledAt: timestamp('canceled_at', { withTimezone: true }),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('fiscal_documents_org_id_uq').on(table.organizationId, table.id),
    uniqueIndex('fiscal_documents_org_key_uq').on(table.organizationId, table.idempotencyKey),
  ],
);

export const fiscalCorrections = pgTable(
  'fiscal_corrections',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    fiscalDocumentId: uuid('fiscal_document_id').notNull(),
    sequence: integer('sequence').notNull(),
    text: text('text').notNull(),
    protocol: varchar('protocol', { length: 60 }),
    idempotencyKey: varchar('idempotency_key', { length: 120 }).notNull(),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('fiscal_corrections_org_id_uq').on(table.organizationId, table.id),
    uniqueIndex('fiscal_corrections_org_key_uq').on(table.organizationId, table.idempotencyKey),
    uniqueIndex('fiscal_corrections_document_sequence_uq').on(
      table.organizationId,
      table.fiscalDocumentId,
      table.sequence,
    ),
    foreignKey({
      name: 'fiscal_corrections_document_fk',
      columns: [table.organizationId, table.fiscalDocumentId],
      foreignColumns: [fiscalDocuments.organizationId, fiscalDocuments.id],
    }),
    check('fiscal_corrections_sequence_ck', sql`${table.sequence} between 1 and 20`),
    check('fiscal_corrections_text_ck', sql`char_length(btrim(${table.text})) between 15 and 1000`),
  ],
);

export const fiscalDocumentItems = pgTable('fiscal_document_items', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id),
  fiscalDocumentId: uuid('fiscal_document_id').notNull(),
  productId: uuid('product_id').notNull(),
  quantity: numeric('quantity', { precision: 19, scale: 4 }).notNull(),
  unitPrice: numeric('unit_price', { precision: 19, scale: 4 }).notNull(),
  lineTotal: numeric('line_total', { precision: 19, scale: 2 }),
  taxBase: numeric('tax_base', { precision: 19, scale: 2 }),
  ncm: varchar('ncm', { length: 8 }),
  cfop: varchar('cfop', { length: 4 }),
  icmsCst: varchar('icms_cst', { length: 3 }),
  icmsCsosn: varchar('icms_csosn', { length: 4 }),
  icmsRate: numeric('icms_rate', { precision: 7, scale: 4 }),
  icmsAmount: numeric('icms_amount', { precision: 19, scale: 2 }),
  pisCst: varchar('pis_cst', { length: 2 }),
  pisRate: numeric('pis_rate', { precision: 7, scale: 4 }),
  pisAmount: numeric('pis_amount', { precision: 19, scale: 2 }),
  cofinsCst: varchar('cofins_cst', { length: 2 }),
  cofinsRate: numeric('cofins_rate', { precision: 7, scale: 4 }),
  cofinsAmount: numeric('cofins_amount', { precision: 19, scale: 2 }),
  ibsCbsCst: varchar('ibs_cbs_cst', { length: 3 }),
  cClassTrib: varchar('c_class_trib', { length: 6 }),
  ibsCbsBase: numeric('ibs_cbs_base', { precision: 19, scale: 2 }),
  ibsUfRate: numeric('ibs_uf_rate', { precision: 7, scale: 4 }),
  ibsUfAmount: numeric('ibs_uf_amount', { precision: 19, scale: 2 }),
  ibsMunRate: numeric('ibs_mun_rate', { precision: 7, scale: 4 }),
  ibsMunAmount: numeric('ibs_mun_amount', { precision: 19, scale: 2 }),
  cbsRate: numeric('cbs_rate', { precision: 7, scale: 4 }),
  cbsAmount: numeric('cbs_amount', { precision: 19, scale: 2 }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const receivables = pgTable(
  'receivables',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    customerId: uuid('customer_id').notNull(),
    salesOrderId: uuid('sales_order_id').notNull(),
    installment: integer('installment').notNull(),
    amount: numeric('amount', { precision: 19, scale: 4 }).notNull(),
    balance: numeric('balance', { precision: 19, scale: 4 }).notNull(),
    dueDate: date('due_date', { mode: 'string' }).notNull(),
    status: varchar('status', { length: 20 }).notNull().default('OPEN'),
    ...timestamps,
  },
  (table) => [uniqueIndex('receivables_org_id_uq').on(table.organizationId, table.id)],
);

export const payables = pgTable(
  'payables',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    supplierId: uuid('supplier_id').notNull(),
    purchaseOrderId: uuid('purchase_order_id').notNull(),
    amount: numeric('amount', { precision: 19, scale: 4 }).notNull(),
    balance: numeric('balance', { precision: 19, scale: 4 }).notNull(),
    dueDate: date('due_date', { mode: 'string' }).notNull(),
    status: varchar('status', { length: 20 }).notNull().default('OPEN'),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('payables_org_id_uq').on(table.organizationId, table.id),
    uniqueIndex('payables_purchase_uq').on(table.organizationId, table.purchaseOrderId),
  ],
);

export const inventoryCounts = pgTable(
  'inventory_counts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    warehouseId: uuid('warehouse_id').notNull(),
    status: varchar('status', { length: 20 }).notNull().default('DRAFT'),
    idempotencyKey: varchar('idempotency_key', { length: 120 }).notNull(),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    postedAt: timestamp('posted_at', { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('inventory_counts_org_id_uq').on(table.organizationId, table.id),
    uniqueIndex('inventory_counts_org_key_uq').on(table.organizationId, table.idempotencyKey),
  ],
);

export const inventoryCountItems = pgTable('inventory_count_items', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id),
  inventoryCountId: uuid('inventory_count_id').notNull(),
  productId: uuid('product_id').notNull(),
  countedQuantity: numeric('counted_quantity', { precision: 19, scale: 4 }).notNull(),
  systemQuantity: numeric('system_quantity', { precision: 19, scale: 4 }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const printers = pgTable(
  'printers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    name: varchar('name', { length: 80 }).notNull(),
    role: varchar('role', { length: 20 }).notNull(),
    paper: varchar('paper', { length: 20 }).notNull(),
    copies: integer('copies').notNull().default(1),
    active: boolean('active').notNull().default(true),
    isDefault: boolean('is_default').notNull().default(false),
    systemName: varchar('system_name', { length: 120 }),
    networkHost: varchar('network_host', { length: 80 }),
    networkPort: integer('network_port').notNull().default(9100),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('printers_org_id_uq').on(table.organizationId, table.id),
    index('printers_org_role_idx').on(table.organizationId, table.role),
    uniqueIndex('printers_org_default_role_uq')
      .on(table.organizationId, table.role)
      .where(sql`${table.isDefault} and ${table.active}`),
    check('printers_role_ck', sql`${table.role} in ('RECEIPT', 'QUOTE', 'INVOICE')`),
    check('printers_paper_ck', sql`${table.paper} in ('THERMAL_58', 'THERMAL_80', 'A4')`),
    check('printers_copies_ck', sql`${table.copies} between 1 and 5`),
    check('printers_network_port_ck', sql`${table.networkPort} between 1 and 65535`),
    check(
      'printers_system_name_ck',
      sql`${table.systemName} is null or length(btrim(${table.systemName})) > 0`,
    ),
    check(
      'printers_role_paper_ck',
      sql`(${table.role} in ('RECEIPT', 'QUOTE') and ${table.paper} in ('THERMAL_58', 'THERMAL_80')) or (${table.role} = 'INVOICE' and ${table.paper} = 'A4')`,
    ),
  ],
);

export const marketplaceAccounts = pgTable(
  'marketplace_accounts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    channel: varchar('channel', { length: 20 }).notNull(),
    externalSellerId: varchar('external_seller_id', { length: 80 }).notNull(),
    sellerName: varchar('seller_name', { length: 160 }),
    accessToken: text('access_token').notNull(),
    refreshToken: text('refresh_token').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    active: boolean('active').notNull().default(true),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('marketplace_accounts_org_id_uq').on(table.organizationId, table.id),
    uniqueIndex('marketplace_accounts_org_channel_uq').on(table.organizationId, table.channel),
    check('marketplace_accounts_channel_ck', sql`${table.channel} in ('MERCADO_LIVRE', 'SHOPEE', 'AMAZON')`),
  ],
);

export const marketplaceApps = pgTable(
  'marketplace_apps',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    channel: varchar('channel', { length: 20 }).notNull(),
    clientId: varchar('client_id', { length: 200 }).notNull(),
    clientSecret: text('client_secret').notNull(),
    redirectUri: varchar('redirect_uri', { length: 300 }).notNull(),
    apiHost: varchar('api_host', { length: 200 }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('marketplace_apps_org_id_uq').on(table.organizationId, table.id),
    uniqueIndex('marketplace_apps_org_channel_uq').on(table.organizationId, table.channel),
    check('marketplace_apps_channel_ck', sql`${table.channel} in ('MERCADO_LIVRE', 'SHOPEE', 'AMAZON')`),
    check(
      'marketplace_apps_redirect_ck',
      sql`${table.redirectUri} ~ '^https?://[^ ]+/marketplace/callback$'`,
    ),
  ],
);

const jpegBytes = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return 'bytea';
  },
});

export const marketplaceMedia = pgTable(
  'marketplace_media',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    byteSize: integer('byte_size').notNull(),
    bytes: jpegBytes('bytes').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('marketplace_media_org_id_uq').on(table.organizationId, table.id),
    check('marketplace_media_size_ck', sql`${table.byteSize} between 32 and 2000000`),
  ],
);

export const marketplaceListings = pgTable(
  'marketplace_listings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    accountId: uuid('account_id').notNull(),
    productId: uuid('product_id').notNull(),
    externalId: varchar('external_id', { length: 80 }).notNull(),
    categoryId: varchar('category_id', { length: 80 }).notNull(),
    imageUrl: text('image_url').notNull(),
    imageUrls: jsonb('image_urls').$type<string[]>().notNull().default([]),
    title: varchar('title', { length: 200 }).notNull().default(''),
    description: text('description').notNull().default(''),
    price: numeric('price', { precision: 19, scale: 4 }).notNull().default('0'),
    condition: varchar('condition', { length: 10 }).notNull().default('NEW'),
    listingType: varchar('listing_type', { length: 40 }),
    brand: varchar('brand', { length: 120 }),
    gtin: varchar('gtin', { length: 20 }),
    sellerSku: varchar('seller_sku', { length: 80 }),
    weightKg: numeric('weight_kg', { precision: 19, scale: 4 }),
    packageLength: numeric('package_length', { precision: 19, scale: 4 }),
    packageWidth: numeric('package_width', { precision: 19, scale: 4 }),
    packageHeight: numeric('package_height', { precision: 19, scale: 4 }),
    warrantyType: varchar('warranty_type', { length: 20 }),
    warrantyDays: integer('warranty_days'),
    logisticId: integer('logistic_id'),
    attributes: jsonb('attributes').$type<Array<{ id: string; value: string }>>().notNull().default([]),
    status: varchar('status', { length: 20 }).notNull().default('ACTIVE'),
    lastError: text('last_error'),
    syncedAt: timestamp('synced_at', { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('marketplace_listings_org_id_uq').on(table.organizationId, table.id),
    uniqueIndex('marketplace_listings_org_account_product_uq').on(
      table.organizationId,
      table.accountId,
      table.productId,
    ),
    uniqueIndex('marketplace_listings_org_account_external_uq').on(
      table.organizationId,
      table.accountId,
      table.externalId,
    ),
    index('marketplace_listings_product_idx').on(table.organizationId, table.productId),
    foreignKey({
      name: 'marketplace_listings_account_tenant_fk',
      columns: [table.organizationId, table.accountId],
      foreignColumns: [marketplaceAccounts.organizationId, marketplaceAccounts.id],
    }),
    foreignKey({
      name: 'marketplace_listings_product_tenant_fk',
      columns: [table.organizationId, table.productId],
      foreignColumns: [products.organizationId, products.id],
    }),
    check('marketplace_listings_status_ck', sql`${table.status} in ('ACTIVE', 'PAUSED')`),
    check(
      'marketplace_listings_image_ck',
      sql`${table.imageUrl} ~ '^https://' or ${table.imageUrl} ~ '^media:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'`,
    ),
    check('marketplace_listings_condition_ck', sql`${table.condition} in ('NEW', 'USED')`),
    check('marketplace_listings_price_ck', sql`${table.price} >= 0`),
    check(
      'marketplace_listings_listing_type_ck',
      sql`${table.listingType} is null or ${table.listingType} in ('gold_special', 'gold_pro', 'free')`,
    ),
    check(
      'marketplace_listings_warranty_ck',
      sql`${table.warrantyType} is null or ${table.warrantyType} in ('NONE', 'SELLER', 'FACTORY')`,
    ),
  ],
);

export const marketplaceStockOutbox = pgTable(
  'marketplace_stock_outbox',
  {
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    productId: uuid('product_id').notNull(),
    queuedAt: timestamp('queued_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.organizationId, table.productId] }),
    foreignKey({
      name: 'marketplace_stock_outbox_product_tenant_fk',
      columns: [table.organizationId, table.productId],
      foreignColumns: [products.organizationId, products.id],
    }),
  ],
);

export const marketplaceOrderImports = pgTable(
  'marketplace_order_imports',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    channel: varchar('channel', { length: 20 }).notNull(),
    externalOrderId: varchar('external_order_id', { length: 80 }).notNull(),
    salesOrderId: uuid('sales_order_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('marketplace_order_imports_org_id_uq').on(table.organizationId, table.id),
    uniqueIndex('marketplace_order_imports_external_uq').on(
      table.organizationId,
      table.channel,
      table.externalOrderId,
    ),
    check(
      'marketplace_order_imports_channel_ck',
      sql`${table.channel} in ('MERCADO_LIVRE', 'SHOPEE', 'AMAZON')`,
    ),
    foreignKey({
      name: 'marketplace_order_imports_order_fk',
      columns: [table.organizationId, table.salesOrderId],
      foreignColumns: [salesOrders.organizationId, salesOrders.id],
    }),
  ],
);

export const notifications = pgTable(
  'notifications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    title: varchar('title', { length: 160 }).notNull(),
    body: varchar('body', { length: 500 }).notNull(),
    readAt: timestamp('read_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('notifications_org_id_uq').on(table.organizationId, table.id),
    index('notifications_org_created_idx').on(table.organizationId, table.createdAt),
  ],
);

export const auditEvents = pgTable(
  'audit_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    actorUserId: uuid('actor_user_id').references(() => users.id),
    action: varchar('action', { length: 100 }).notNull(),
    entityType: varchar('entity_type', { length: 100 }).notNull(),
    entityId: uuid('entity_id'),
    payload: jsonb('payload').notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('audit_events_org_created_idx').on(table.organizationId, table.createdAt)],
);
