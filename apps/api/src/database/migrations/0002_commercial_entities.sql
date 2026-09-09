CREATE TYPE customer_kind AS ENUM ('PERSON', 'COMPANY');
CREATE TYPE customer_status AS ENUM ('ACTIVE', 'INACTIVE', 'BLOCKED');
CREATE TYPE customer_tax_payer_type AS ENUM ('CONTRIBUTOR', 'EXEMPT', 'NON_CONTRIBUTOR');
CREATE TYPE product_kind AS ENUM ('PRODUCT', 'SERVICE');
CREATE TYPE product_status AS ENUM ('ACTIVE', 'INACTIVE');
CREATE TYPE product_unit AS ENUM ('UN', 'PC', 'CX', 'KG', 'G', 'L', 'ML', 'M', 'M2', 'M3');

ALTER TABLE customers
  ADD COLUMN code varchar(40),
  ADD COLUMN kind customer_kind NOT NULL DEFAULT 'PERSON',
  ADD COLUMN trade_name varchar(160),
  ADD COLUMN state_registration varchar(40),
  ADD COLUMN municipal_registration varchar(40),
  ADD COLUMN tax_payer_type customer_tax_payer_type NOT NULL DEFAULT 'NON_CONTRIBUTOR',
  ADD COLUMN contact_name varchar(160),
  ADD COLUMN mobile varchar(40),
  ADD COLUMN birth_date date,
  ADD COLUMN zip_code varchar(20),
  ADD COLUMN street varchar(160),
  ADD COLUMN number varchar(30),
  ADD COLUMN complement varchar(120),
  ADD COLUMN district varchar(120),
  ADD COLUMN city varchar(120),
  ADD COLUMN state varchar(80),
  ADD COLUMN country varchar(80) NOT NULL DEFAULT 'Brasil',
  ADD COLUMN credit_limit numeric(19,4),
  ADD COLUMN payment_terms_days integer NOT NULL DEFAULT 0,
  ADD COLUMN notes text,
  ADD COLUMN status customer_status NOT NULL DEFAULT 'ACTIVE';

UPDATE customers
SET code = 'C-' || upper(substr(replace(id::text, '-', ''), 1, 12))
WHERE code IS NULL;

ALTER TABLE customers
  ALTER COLUMN code SET DEFAULT ('C-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))),
  ALTER COLUMN code SET NOT NULL,
  ADD CONSTRAINT customers_credit_limit_ck CHECK (credit_limit IS NULL OR credit_limit >= 0),
  ADD CONSTRAINT customers_payment_terms_days_ck CHECK (payment_terms_days >= 0);

CREATE UNIQUE INDEX customers_org_code_uq ON customers (organization_id, code);
CREATE INDEX customers_org_name_idx ON customers (organization_id, name);

ALTER TABLE products
  ADD COLUMN barcode varchar(80),
  ADD COLUMN kind product_kind NOT NULL DEFAULT 'PRODUCT',
  ADD COLUMN category varchar(120),
  ADD COLUMN brand varchar(120),
  ADD COLUMN unit product_unit NOT NULL DEFAULT 'UN',
  ADD COLUMN cost_price numeric(19,4),
  ADD COLUMN minimum_price numeric(19,4),
  ADD COLUMN wholesale_price numeric(19,4),
  ADD COLUMN track_stock boolean NOT NULL DEFAULT true,
  ADD COLUMN minimum_stock numeric(19,4),
  ADD COLUMN maximum_stock numeric(19,4),
  ADD COLUMN ncm varchar(8),
  ADD COLUMN cest varchar(7),
  ADD COLUMN origin_code varchar(1),
  ADD COLUMN tax_rate numeric(7,4),
  ADD COLUMN gross_weight numeric(19,4),
  ADD COLUMN net_weight numeric(19,4),
  ADD COLUMN dimensions_length numeric(19,4),
  ADD COLUMN dimensions_width numeric(19,4),
  ADD COLUMN dimensions_height numeric(19,4),
  ADD COLUMN notes text,
  ADD COLUMN status product_status;

UPDATE products
SET status = CASE WHEN active THEN 'ACTIVE'::product_status ELSE 'INACTIVE'::product_status END
WHERE status IS NULL;

ALTER TABLE products
  ALTER COLUMN status SET DEFAULT 'ACTIVE',
  ALTER COLUMN status SET NOT NULL,
  ADD CONSTRAINT products_cost_price_ck CHECK (cost_price IS NULL OR cost_price >= 0),
  ADD CONSTRAINT products_minimum_price_ck CHECK (
    minimum_price IS NULL OR (minimum_price >= 0 AND minimum_price <= price)
  ),
  ADD CONSTRAINT products_wholesale_price_ck CHECK (wholesale_price IS NULL OR wholesale_price >= 0),
  ADD CONSTRAINT products_stock_limits_ck CHECK (
    (minimum_stock IS NULL OR minimum_stock >= 0)
    AND (maximum_stock IS NULL OR maximum_stock >= 0)
    AND (minimum_stock IS NULL OR maximum_stock IS NULL OR minimum_stock <= maximum_stock)
  ),
  ADD CONSTRAINT products_tax_rate_ck CHECK (tax_rate IS NULL OR (tax_rate >= 0 AND tax_rate <= 100)),
  ADD CONSTRAINT products_weight_ck CHECK (
    (gross_weight IS NULL OR gross_weight >= 0)
    AND (net_weight IS NULL OR net_weight >= 0)
    AND (gross_weight IS NULL OR net_weight IS NULL OR net_weight <= gross_weight)
  ),
  ADD CONSTRAINT products_dimensions_ck CHECK (
    (dimensions_length IS NULL OR dimensions_length >= 0)
    AND (dimensions_width IS NULL OR dimensions_width >= 0)
    AND (dimensions_height IS NULL OR dimensions_height >= 0)
  ),
  ADD CONSTRAINT products_status_active_ck CHECK (active = (status = 'ACTIVE'));

CREATE INDEX products_org_barcode_idx ON products (organization_id, barcode);
CREATE INDEX products_org_name_idx ON products (organization_id, name);
