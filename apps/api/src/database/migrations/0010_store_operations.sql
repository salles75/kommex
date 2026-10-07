-- Store operations: company profile, human order numbers, cash, fiscal documents and titles.
-- membership_role stays a varchar so new jobs can be added inside this transaction.

ALTER TABLE organization_memberships
  ALTER COLUMN role TYPE varchar(20) USING role::text;

DROP TYPE membership_role;

ALTER TABLE organization_memberships
  ADD CONSTRAINT memberships_role_ck CHECK (
    role IN ('OWNER', 'ADMIN', 'MEMBER', 'CASHIER', 'SELLER')
  );

ALTER TABLE organization_memberships
  ADD COLUMN commission_percent numeric(5, 2);

ALTER TABLE organization_memberships
  ADD CONSTRAINT memberships_commission_percent_ck CHECK (
    commission_percent IS NULL
    OR (commission_percent >= 0 AND commission_percent <= 100)
  );

ALTER TABLE organizations
  ADD COLUMN document varchar(20),
  ADD COLUMN state_registration varchar(40),
  ADD COLUMN municipal_registration varchar(40),
  ADD COLUMN tax_regime varchar(32),
  ADD COLUMN email varchar(254),
  ADD COLUMN phone varchar(40),
  ADD COLUMN zip_code varchar(20),
  ADD COLUMN street varchar(160),
  ADD COLUMN number varchar(30),
  ADD COLUMN complement varchar(120),
  ADD COLUMN district varchar(120),
  ADD COLUMN city varchar(120),
  ADD COLUMN state varchar(2);

ALTER TABLE organizations
  ADD CONSTRAINT organizations_tax_regime_ck CHECK (
    tax_regime IS NULL
    OR tax_regime IN ('SIMPLES_NACIONAL', 'LUCRO_PRESUMIDO', 'LUCRO_REAL')
  );

ALTER TABLE organizations
  ADD CONSTRAINT organizations_state_ck CHECK (state IS NULL OR state ~ '^[A-Z]{2}$');

CREATE UNIQUE INDEX organizations_document_uq
  ON organizations (document)
  WHERE document IS NOT NULL;

ALTER TABLE branches
  ADD COLUMN document varchar(20),
  ADD COLUMN state_registration varchar(40),
  ADD COLUMN phone varchar(40),
  ADD COLUMN zip_code varchar(20),
  ADD COLUMN street varchar(160),
  ADD COLUMN number varchar(30),
  ADD COLUMN complement varchar(120),
  ADD COLUMN district varchar(120),
  ADD COLUMN city varchar(120),
  ADD COLUMN state varchar(2),
  ADD COLUMN default_warehouse_id uuid,
  ADD COLUMN fiscal_environment varchar(20) NOT NULL DEFAULT 'HOMOLOGATION',
  ADD COLUMN crt varchar(1),
  ADD COLUMN nfe_series varchar(10) NOT NULL DEFAULT '1',
  ADD COLUMN nfce_series varchar(10) NOT NULL DEFAULT '1',
  ADD COLUMN nfce_csc_id varchar(10),
  ADD COLUMN nfce_csc_token varchar(80),
  ADD COLUMN nfce_cancel_minutes integer NOT NULL DEFAULT 30,
  ADD COLUMN nfe_cancel_minutes integer NOT NULL DEFAULT 1440;

ALTER TABLE branches
  ADD CONSTRAINT branches_fiscal_environment_ck CHECK (
    fiscal_environment IN ('HOMOLOGATION', 'PRODUCTION')
  );

ALTER TABLE branches
  ADD CONSTRAINT branches_state_ck CHECK (state IS NULL OR state ~ '^[A-Z]{2}$');

ALTER TABLE branches
  ADD CONSTRAINT branches_cancel_minutes_ck CHECK (
    nfce_cancel_minutes BETWEEN 1 AND 10080
    AND nfe_cancel_minutes BETWEEN 1 AND 10080
  );

ALTER TABLE suppliers
  ADD COLUMN payment_terms_days integer NOT NULL DEFAULT 0;

ALTER TABLE suppliers
  ADD CONSTRAINT suppliers_payment_terms_days_ck CHECK (payment_terms_days >= 0);

ALTER TABLE products
  ADD COLUMN cfop_internal varchar(4),
  ADD COLUMN cfop_interstate varchar(4),
  ADD COLUMN icms_cst varchar(3),
  ADD COLUMN icms_csosn varchar(4),
  ADD COLUMN pis_cst varchar(2),
  ADD COLUMN cofins_cst varchar(2),
  ADD COLUMN icms_rate numeric(7, 4),
  ADD COLUMN pis_rate numeric(7, 4),
  ADD COLUMN cofins_rate numeric(7, 4);

ALTER TABLE products
  ADD CONSTRAINT products_cfop_ck CHECK (
    (cfop_internal IS NULL OR cfop_internal ~ '^[0-9]{4}$')
    AND (cfop_interstate IS NULL OR cfop_interstate ~ '^[0-9]{4}$')
  );

ALTER TABLE products
  ADD CONSTRAINT products_tax_rates_ck CHECK (
    (icms_rate IS NULL OR (icms_rate >= 0 AND icms_rate <= 100))
    AND (pis_rate IS NULL OR (pis_rate >= 0 AND pis_rate <= 100))
    AND (cofins_rate IS NULL OR (cofins_rate >= 0 AND cofins_rate <= 100))
  );

CREATE TABLE sales_order_sequences (
  organization_id uuid PRIMARY KEY REFERENCES organizations (id),
  last_number integer NOT NULL CHECK (last_number >= 0)
);

ALTER TABLE sales_orders
  ADD COLUMN number varchar(40),
  ADD COLUMN branch_id uuid,
  ADD COLUMN seller_user_id uuid REFERENCES users (id),
  ADD COLUMN channel varchar(20) NOT NULL DEFAULT 'ORDER',
  ADD COLUMN payment_mode varchar(20) NOT NULL DEFAULT 'CREDIT',
  ADD COLUMN fiscal_status varchar(20) NOT NULL DEFAULT 'NONE',
  ADD COLUMN notes text,
  ADD COLUMN carrier_name varchar(160),
  ADD COLUMN freight_amount numeric(19, 4) NOT NULL DEFAULT 0,
  ADD COLUMN change_amount numeric(19, 4) NOT NULL DEFAULT 0,
  ADD COLUMN installment_count integer NOT NULL DEFAULT 1;

WITH numbered AS (
  SELECT id, row_number() OVER (PARTITION BY organization_id ORDER BY created_at, id) AS n
  FROM sales_orders
)
UPDATE sales_orders AS orders
SET number = 'PV-' || lpad(numbered.n::text, 6, '0')
FROM numbered
WHERE orders.id = numbered.id;

INSERT INTO sales_order_sequences (organization_id, last_number)
SELECT organization_id, count(*)::integer
FROM sales_orders
GROUP BY organization_id;

ALTER TABLE sales_orders
  ALTER COLUMN number SET NOT NULL;

ALTER TABLE sales_orders
  ADD CONSTRAINT sales_orders_channel_ck CHECK (channel IN ('COUNTER', 'ORDER', 'FIELD'));

ALTER TABLE sales_orders
  ADD CONSTRAINT sales_orders_payment_mode_ck CHECK (payment_mode IN ('CASH', 'CREDIT'));

ALTER TABLE sales_orders
  ADD CONSTRAINT sales_orders_fiscal_status_ck CHECK (
    fiscal_status IN ('NONE', 'PENDING', 'PARTIAL', 'AUTHORIZED', 'REJECTED')
  );

ALTER TABLE sales_orders
  ADD CONSTRAINT sales_orders_money_ck CHECK (freight_amount >= 0 AND change_amount >= 0);

ALTER TABLE sales_orders
  ADD CONSTRAINT sales_orders_installment_count_ck CHECK (installment_count BETWEEN 1 AND 48);

CREATE UNIQUE INDEX sales_orders_org_number_uq ON sales_orders (organization_id, number);

ALTER TABLE sales_orders
  ADD CONSTRAINT sales_orders_branch_tenant_fk
  FOREIGN KEY (organization_id, branch_id) REFERENCES branches (organization_id, id);

ALTER TABLE sales_order_items
  ADD COLUMN list_unit_price numeric(19, 4),
  ADD COLUMN discount_amount numeric(19, 4) NOT NULL DEFAULT 0,
  ADD COLUMN package_id uuid,
  ADD COLUMN package_quantity numeric(19, 4);

UPDATE sales_order_items
SET list_unit_price = unit_price
WHERE list_unit_price IS NULL;

ALTER TABLE sales_order_items
  ALTER COLUMN list_unit_price SET NOT NULL;

ALTER TABLE sales_order_items
  ADD CONSTRAINT sales_order_items_discount_ck CHECK (
    list_unit_price >= 0 AND discount_amount >= 0 AND (package_quantity IS NULL OR package_quantity > 0)
  );

CREATE TABLE product_packages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id),
  product_id uuid NOT NULL,
  name varchar(80) NOT NULL,
  factor numeric(19, 4) NOT NULL,
  barcode varchar(80),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT product_packages_factor_ck CHECK (factor > 0),
  CONSTRAINT product_packages_product_tenant_fk
    FOREIGN KEY (organization_id, product_id) REFERENCES products (organization_id, id)
);

CREATE UNIQUE INDEX product_packages_org_id_uq ON product_packages (organization_id, id);
CREATE UNIQUE INDEX product_packages_org_product_name_uq
  ON product_packages (organization_id, product_id, name);
CREATE UNIQUE INDEX product_packages_org_barcode_uq
  ON product_packages (organization_id, barcode)
  WHERE barcode IS NOT NULL;

ALTER TABLE sales_order_items
  ADD CONSTRAINT sales_order_items_package_tenant_fk
  FOREIGN KEY (organization_id, package_id) REFERENCES product_packages (organization_id, id);

CREATE TABLE price_quantity_breaks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id),
  price_list_id uuid NOT NULL,
  product_id uuid NOT NULL,
  min_quantity numeric(19, 4) NOT NULL,
  price numeric(19, 4) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT price_quantity_breaks_ck CHECK (min_quantity > 0 AND price >= 0),
  CONSTRAINT price_quantity_breaks_list_tenant_fk
    FOREIGN KEY (organization_id, price_list_id) REFERENCES price_lists (organization_id, id),
  CONSTRAINT price_quantity_breaks_product_tenant_fk
    FOREIGN KEY (organization_id, product_id) REFERENCES products (organization_id, id)
);

CREATE UNIQUE INDEX price_quantity_breaks_org_id_uq ON price_quantity_breaks (organization_id, id);
CREATE UNIQUE INDEX price_quantity_breaks_tier_uq
  ON price_quantity_breaks (organization_id, price_list_id, product_id, min_quantity);

CREATE TABLE cash_registers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id),
  branch_id uuid NOT NULL,
  warehouse_id uuid NOT NULL,
  name varchar(80) NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT cash_registers_branch_tenant_fk
    FOREIGN KEY (organization_id, branch_id) REFERENCES branches (organization_id, id),
  CONSTRAINT cash_registers_warehouse_tenant_fk
    FOREIGN KEY (organization_id, warehouse_id) REFERENCES warehouses (organization_id, id)
);

CREATE UNIQUE INDEX cash_registers_org_id_uq ON cash_registers (organization_id, id);
CREATE UNIQUE INDEX cash_registers_org_name_uq ON cash_registers (organization_id, name);

CREATE TABLE cash_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id),
  register_id uuid NOT NULL,
  opened_by uuid NOT NULL REFERENCES users (id),
  status varchar(20) NOT NULL DEFAULT 'OPEN',
  opening_amount numeric(19, 4) NOT NULL,
  expected_cash numeric(19, 4),
  counted_cash numeric(19, 4),
  difference_cash numeric(19, 4),
  idempotency_key varchar(120) NOT NULL,
  opened_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  closed_by uuid REFERENCES users (id),
  CONSTRAINT cash_sessions_status_ck CHECK (status IN ('OPEN', 'CLOSED')),
  CONSTRAINT cash_sessions_opening_ck CHECK (opening_amount >= 0),
  CONSTRAINT cash_sessions_register_tenant_fk
    FOREIGN KEY (organization_id, register_id) REFERENCES cash_registers (organization_id, id)
);

CREATE UNIQUE INDEX cash_sessions_org_id_uq ON cash_sessions (organization_id, id);
CREATE UNIQUE INDEX cash_sessions_org_key_uq ON cash_sessions (organization_id, idempotency_key);
CREATE UNIQUE INDEX cash_sessions_one_open_register_uq ON cash_sessions (register_id) WHERE status = 'OPEN';
CREATE UNIQUE INDEX cash_sessions_one_open_user_uq
  ON cash_sessions (organization_id, opened_by) WHERE status = 'OPEN';

CREATE TABLE cash_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id),
  session_id uuid NOT NULL,
  kind varchar(20) NOT NULL,
  amount numeric(19, 4) NOT NULL,
  reason varchar(200) NOT NULL,
  created_by uuid NOT NULL REFERENCES users (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT cash_movements_kind_ck CHECK (kind IN ('WITHDRAWAL', 'SUPPLY')),
  CONSTRAINT cash_movements_amount_ck CHECK (amount > 0),
  CONSTRAINT cash_movements_session_tenant_fk
    FOREIGN KEY (organization_id, session_id) REFERENCES cash_sessions (organization_id, id)
);

CREATE INDEX cash_movements_session_idx ON cash_movements (organization_id, session_id);

CREATE TABLE sale_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id),
  sales_order_id uuid NOT NULL,
  cash_session_id uuid,
  method varchar(20) NOT NULL,
  amount numeric(19, 4) NOT NULL,
  voucher_id uuid,
  created_by uuid NOT NULL REFERENCES users (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sale_payments_method_ck CHECK (
    method IN ('CASH', 'PIX', 'CARD', 'STORE_CREDIT')
  ),
  CONSTRAINT sale_payments_amount_ck CHECK (amount > 0),
  CONSTRAINT sale_payments_order_tenant_fk
    FOREIGN KEY (organization_id, sales_order_id) REFERENCES sales_orders (organization_id, id),
  CONSTRAINT sale_payments_session_tenant_fk
    FOREIGN KEY (organization_id, cash_session_id) REFERENCES cash_sessions (organization_id, id)
);

CREATE INDEX sale_payments_order_idx ON sale_payments (organization_id, sales_order_id);
CREATE INDEX sale_payments_session_idx ON sale_payments (organization_id, cash_session_id);

CREATE TABLE store_vouchers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id),
  code varchar(40) NOT NULL,
  customer_id uuid,
  sales_return_id uuid,
  amount numeric(19, 4) NOT NULL,
  balance numeric(19, 4) NOT NULL,
  status varchar(20) NOT NULL DEFAULT 'OPEN',
  created_by uuid NOT NULL REFERENCES users (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT store_vouchers_status_ck CHECK (status IN ('OPEN', 'REDEEMED', 'CANCELED')),
  CONSTRAINT store_vouchers_amount_ck CHECK (amount > 0 AND balance >= 0 AND balance <= amount),
  CONSTRAINT store_vouchers_customer_tenant_fk
    FOREIGN KEY (organization_id, customer_id) REFERENCES customers (organization_id, id),
  CONSTRAINT store_vouchers_return_tenant_fk
    FOREIGN KEY (organization_id, sales_return_id) REFERENCES sales_returns (organization_id, id)
);

CREATE UNIQUE INDEX store_vouchers_org_id_uq ON store_vouchers (organization_id, id);
CREATE UNIQUE INDEX store_vouchers_org_code_uq ON store_vouchers (organization_id, code);
CREATE UNIQUE INDEX store_vouchers_org_return_uq
  ON store_vouchers (organization_id, sales_return_id)
  WHERE sales_return_id IS NOT NULL;

CREATE TABLE fiscal_number_sequences (
  organization_id uuid NOT NULL REFERENCES organizations (id),
  branch_id uuid NOT NULL,
  kind varchar(10) NOT NULL,
  series varchar(10) NOT NULL,
  last_number integer NOT NULL CHECK (last_number >= 0),
  PRIMARY KEY (organization_id, branch_id, kind, series),
  CONSTRAINT fiscal_number_sequences_kind_ck CHECK (kind IN ('NFCE', 'NFE')),
  CONSTRAINT fiscal_number_sequences_branch_tenant_fk
    FOREIGN KEY (organization_id, branch_id) REFERENCES branches (organization_id, id)
);

CREATE TABLE fiscal_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id),
  branch_id uuid NOT NULL,
  sales_order_id uuid NOT NULL,
  kind varchar(10) NOT NULL,
  status varchar(20) NOT NULL DEFAULT 'DRAFT',
  environment varchar(20) NOT NULL,
  series varchar(10) NOT NULL,
  number integer,
  access_key varchar(44),
  provider_protocol varchar(60),
  rejection_reason text,
  payload jsonb NOT NULL DEFAULT '{}',
  idempotency_key varchar(120) NOT NULL,
  authorized_at timestamptz,
  canceled_at timestamptz,
  created_by uuid NOT NULL REFERENCES users (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fiscal_documents_kind_ck CHECK (kind IN ('NFCE', 'NFE')),
  CONSTRAINT fiscal_documents_status_ck CHECK (
    status IN ('DRAFT', 'VALIDATED', 'QUEUED', 'SUBMITTED', 'AUTHORIZED', 'REJECTED', 'CANCELED')
  ),
  CONSTRAINT fiscal_documents_environment_ck CHECK (environment IN ('HOMOLOGATION', 'PRODUCTION')),
  CONSTRAINT fiscal_documents_branch_tenant_fk
    FOREIGN KEY (organization_id, branch_id) REFERENCES branches (organization_id, id),
  CONSTRAINT fiscal_documents_order_tenant_fk
    FOREIGN KEY (organization_id, sales_order_id) REFERENCES sales_orders (organization_id, id)
);

CREATE UNIQUE INDEX fiscal_documents_org_id_uq ON fiscal_documents (organization_id, id);
CREATE UNIQUE INDEX fiscal_documents_org_key_uq ON fiscal_documents (organization_id, idempotency_key);
CREATE UNIQUE INDEX fiscal_documents_number_uq
  ON fiscal_documents (organization_id, branch_id, kind, series, number)
  WHERE number IS NOT NULL AND status <> 'CANCELED';

CREATE TABLE fiscal_document_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id),
  fiscal_document_id uuid NOT NULL,
  product_id uuid NOT NULL,
  quantity numeric(19, 4) NOT NULL,
  unit_price numeric(19, 4) NOT NULL,
  ncm varchar(8),
  cfop varchar(4),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fiscal_document_items_qty_ck CHECK (quantity > 0 AND unit_price >= 0),
  CONSTRAINT fiscal_document_items_doc_tenant_fk
    FOREIGN KEY (organization_id, fiscal_document_id) REFERENCES fiscal_documents (organization_id, id),
  CONSTRAINT fiscal_document_items_product_tenant_fk
    FOREIGN KEY (organization_id, product_id) REFERENCES products (organization_id, id)
);

CREATE INDEX fiscal_document_items_doc_idx
  ON fiscal_document_items (organization_id, fiscal_document_id);

CREATE TABLE receivables (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id),
  customer_id uuid NOT NULL,
  sales_order_id uuid NOT NULL,
  installment integer NOT NULL,
  amount numeric(19, 4) NOT NULL,
  balance numeric(19, 4) NOT NULL,
  due_date date NOT NULL,
  status varchar(20) NOT NULL DEFAULT 'OPEN',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT receivables_status_ck CHECK (status IN ('OPEN', 'PARTIAL', 'PAID', 'CANCELED')),
  CONSTRAINT receivables_amount_ck CHECK (amount > 0 AND balance >= 0 AND balance <= amount),
  CONSTRAINT receivables_installment_ck CHECK (installment >= 1),
  CONSTRAINT receivables_customer_tenant_fk
    FOREIGN KEY (organization_id, customer_id) REFERENCES customers (organization_id, id),
  CONSTRAINT receivables_order_tenant_fk
    FOREIGN KEY (organization_id, sales_order_id) REFERENCES sales_orders (organization_id, id)
);

CREATE UNIQUE INDEX receivables_org_id_uq ON receivables (organization_id, id);
CREATE UNIQUE INDEX receivables_order_installment_uq
  ON receivables (organization_id, sales_order_id, installment);

CREATE TABLE payables (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id),
  supplier_id uuid NOT NULL,
  purchase_order_id uuid NOT NULL,
  amount numeric(19, 4) NOT NULL,
  balance numeric(19, 4) NOT NULL,
  due_date date NOT NULL,
  status varchar(20) NOT NULL DEFAULT 'OPEN',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT payables_status_ck CHECK (status IN ('OPEN', 'PARTIAL', 'PAID', 'CANCELED')),
  CONSTRAINT payables_amount_ck CHECK (amount >= 0 AND balance >= 0 AND balance <= amount),
  CONSTRAINT payables_supplier_tenant_fk
    FOREIGN KEY (organization_id, supplier_id) REFERENCES suppliers (organization_id, id),
  CONSTRAINT payables_order_tenant_fk
    FOREIGN KEY (organization_id, purchase_order_id) REFERENCES purchase_orders (organization_id, id)
);

CREATE UNIQUE INDEX payables_org_id_uq ON payables (organization_id, id);
CREATE UNIQUE INDEX payables_purchase_uq ON payables (organization_id, purchase_order_id);

CREATE TABLE inventory_counts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id),
  warehouse_id uuid NOT NULL,
  status varchar(20) NOT NULL DEFAULT 'DRAFT',
  idempotency_key varchar(120) NOT NULL,
  created_by uuid NOT NULL REFERENCES users (id),
  posted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT inventory_counts_status_ck CHECK (status IN ('DRAFT', 'POSTED', 'CANCELED')),
  CONSTRAINT inventory_counts_warehouse_tenant_fk
    FOREIGN KEY (organization_id, warehouse_id) REFERENCES warehouses (organization_id, id)
);

CREATE UNIQUE INDEX inventory_counts_org_id_uq ON inventory_counts (organization_id, id);
CREATE UNIQUE INDEX inventory_counts_org_key_uq ON inventory_counts (organization_id, idempotency_key);

CREATE TABLE inventory_count_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id),
  inventory_count_id uuid NOT NULL,
  product_id uuid NOT NULL,
  counted_quantity numeric(19, 4) NOT NULL,
  system_quantity numeric(19, 4),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT inventory_count_items_qty_ck CHECK (counted_quantity >= 0),
  CONSTRAINT inventory_count_items_count_tenant_fk
    FOREIGN KEY (organization_id, inventory_count_id) REFERENCES inventory_counts (organization_id, id),
  CONSTRAINT inventory_count_items_product_tenant_fk
    FOREIGN KEY (organization_id, product_id) REFERENCES products (organization_id, id)
);

CREATE UNIQUE INDEX inventory_count_items_product_uq
  ON inventory_count_items (organization_id, inventory_count_id, product_id);
