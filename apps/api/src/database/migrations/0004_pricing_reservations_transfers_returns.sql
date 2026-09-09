ALTER TYPE inventory_movement_type ADD VALUE IF NOT EXISTS 'TRANSFER';
ALTER TYPE inventory_movement_type ADD VALUE IF NOT EXISTS 'RETURN_SALE';
ALTER TYPE inventory_movement_type ADD VALUE IF NOT EXISTS 'RETURN_PURCHASE';
ALTER TYPE sales_order_status ADD VALUE IF NOT EXISTS 'CANCELED';

CREATE TYPE price_list_kind AS ENUM ('RETAIL', 'WHOLESALE', 'PROMOTIONAL');
CREATE TYPE price_list_status AS ENUM ('ACTIVE', 'INACTIVE');
CREATE TYPE inventory_transfer_status AS ENUM ('DRAFT', 'COMPLETED', 'CANCELED');
CREATE TYPE document_status AS ENUM ('DRAFT', 'CONFIRMED', 'CANCELED');

ALTER TABLE stock_balances
  ADD COLUMN reserved_quantity numeric(19,4) NOT NULL DEFAULT 0;
ALTER TABLE stock_balances
  ADD CONSTRAINT stock_balances_reserved_ck
  CHECK (reserved_quantity >= 0 AND reserved_quantity <= quantity);

CREATE TABLE price_lists (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  code varchar(40) NOT NULL
    DEFAULT ('PL-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))),
  name varchar(160) NOT NULL,
  kind price_list_kind NOT NULL DEFAULT 'RETAIL',
  valid_from date,
  valid_to date,
  is_default boolean NOT NULL DEFAULT false,
  status price_list_status NOT NULL DEFAULT 'ACTIVE',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT price_lists_org_id_uq UNIQUE (organization_id, id),
  CONSTRAINT price_lists_org_code_uq UNIQUE (organization_id, code),
  CONSTRAINT price_lists_validity_ck CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_from <= valid_to)
);
CREATE UNIQUE INDEX price_lists_org_default_uq
  ON price_lists (organization_id)
  WHERE is_default;
CREATE INDEX price_lists_org_status_idx ON price_lists (organization_id, status);

CREATE TABLE price_list_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  price_list_id uuid NOT NULL,
  product_id uuid NOT NULL,
  price numeric(19,4) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT price_list_items_org_list_product_uq UNIQUE (organization_id, price_list_id, product_id),
  CONSTRAINT price_list_items_list_tenant_fk FOREIGN KEY (organization_id, price_list_id)
    REFERENCES price_lists (organization_id, id) ON DELETE CASCADE,
  CONSTRAINT price_list_items_product_tenant_fk FOREIGN KEY (organization_id, product_id)
    REFERENCES products (organization_id, id),
  CONSTRAINT price_list_items_price_ck CHECK (price >= 0)
);
CREATE INDEX price_list_items_list_idx ON price_list_items (organization_id, price_list_id);

ALTER TABLE customers ADD COLUMN price_list_id uuid;
ALTER TABLE customers
  ADD CONSTRAINT customers_price_list_tenant_fk
  FOREIGN KEY (organization_id, price_list_id)
  REFERENCES price_lists (organization_id, id);

ALTER TABLE sales_orders ADD COLUMN price_list_id uuid;
ALTER TABLE sales_orders ADD COLUMN reserved boolean NOT NULL DEFAULT false;
ALTER TABLE sales_orders ADD COLUMN canceled_by uuid REFERENCES users(id);
ALTER TABLE sales_orders ADD COLUMN canceled_at timestamptz;
ALTER TABLE sales_orders
  ADD CONSTRAINT sales_orders_price_list_tenant_fk
  FOREIGN KEY (organization_id, price_list_id)
  REFERENCES price_lists (organization_id, id);

CREATE TABLE inventory_transfers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  number varchar(40) NOT NULL
    DEFAULT ('TR-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))),
  from_warehouse_id uuid NOT NULL,
  to_warehouse_id uuid NOT NULL,
  status inventory_transfer_status NOT NULL DEFAULT 'DRAFT',
  idempotency_key varchar(120) NOT NULL,
  notes text,
  created_by uuid NOT NULL REFERENCES users(id),
  completed_by uuid REFERENCES users(id),
  completed_at timestamptz,
  canceled_by uuid REFERENCES users(id),
  canceled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT inventory_transfers_org_id_uq UNIQUE (organization_id, id),
  CONSTRAINT inventory_transfers_org_number_uq UNIQUE (organization_id, number),
  CONSTRAINT inventory_transfers_org_key_uq UNIQUE (organization_id, idempotency_key),
  CONSTRAINT inventory_transfers_from_warehouse_fk FOREIGN KEY (organization_id, from_warehouse_id)
    REFERENCES warehouses (organization_id, id),
  CONSTRAINT inventory_transfers_to_warehouse_fk FOREIGN KEY (organization_id, to_warehouse_id)
    REFERENCES warehouses (organization_id, id),
  CONSTRAINT inventory_transfers_distinct_warehouses_ck CHECK (from_warehouse_id <> to_warehouse_id)
);
CREATE INDEX inventory_transfers_org_status_idx ON inventory_transfers (organization_id, status);

CREATE TABLE inventory_transfer_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  transfer_id uuid NOT NULL,
  product_id uuid NOT NULL,
  quantity numeric(19,4) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT inventory_transfer_items_org_transfer_product_uq UNIQUE (organization_id, transfer_id, product_id),
  CONSTRAINT inventory_transfer_items_transfer_tenant_fk FOREIGN KEY (organization_id, transfer_id)
    REFERENCES inventory_transfers (organization_id, id) ON DELETE CASCADE,
  CONSTRAINT inventory_transfer_items_product_tenant_fk FOREIGN KEY (organization_id, product_id)
    REFERENCES products (organization_id, id),
  CONSTRAINT inventory_transfer_items_quantity_ck CHECK (quantity > 0)
);
CREATE INDEX inventory_transfer_items_transfer_idx ON inventory_transfer_items (organization_id, transfer_id);

CREATE TABLE sales_returns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  number varchar(40) NOT NULL
    DEFAULT ('SR-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))),
  sales_order_id uuid NOT NULL,
  warehouse_id uuid NOT NULL,
  status document_status NOT NULL DEFAULT 'DRAFT',
  idempotency_key varchar(120) NOT NULL,
  total numeric(19,4) NOT NULL DEFAULT 0,
  notes text,
  created_by uuid NOT NULL REFERENCES users(id),
  confirmed_by uuid REFERENCES users(id),
  confirmed_at timestamptz,
  canceled_by uuid REFERENCES users(id),
  canceled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sales_returns_org_id_uq UNIQUE (organization_id, id),
  CONSTRAINT sales_returns_org_number_uq UNIQUE (organization_id, number),
  CONSTRAINT sales_returns_org_key_uq UNIQUE (organization_id, idempotency_key),
  CONSTRAINT sales_returns_order_tenant_fk FOREIGN KEY (organization_id, sales_order_id)
    REFERENCES sales_orders (organization_id, id),
  CONSTRAINT sales_returns_warehouse_tenant_fk FOREIGN KEY (organization_id, warehouse_id)
    REFERENCES warehouses (organization_id, id),
  CONSTRAINT sales_returns_total_ck CHECK (total >= 0)
);
CREATE INDEX sales_returns_org_status_idx ON sales_returns (organization_id, status);
CREATE INDEX sales_returns_org_order_idx ON sales_returns (organization_id, sales_order_id);

CREATE TABLE sales_return_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  sales_return_id uuid NOT NULL,
  product_id uuid NOT NULL,
  quantity numeric(19,4) NOT NULL,
  unit_price numeric(19,4) NOT NULL,
  line_total numeric(19,4) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sales_return_items_org_return_product_uq UNIQUE (organization_id, sales_return_id, product_id),
  CONSTRAINT sales_return_items_return_tenant_fk FOREIGN KEY (organization_id, sales_return_id)
    REFERENCES sales_returns (organization_id, id) ON DELETE CASCADE,
  CONSTRAINT sales_return_items_product_tenant_fk FOREIGN KEY (organization_id, product_id)
    REFERENCES products (organization_id, id),
  CONSTRAINT sales_return_items_quantity_ck CHECK (quantity > 0),
  CONSTRAINT sales_return_items_price_ck CHECK (unit_price >= 0 AND line_total >= 0)
);
CREATE INDEX sales_return_items_return_idx ON sales_return_items (organization_id, sales_return_id);

CREATE TABLE purchase_returns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  number varchar(40) NOT NULL
    DEFAULT ('PR-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))),
  purchase_order_id uuid NOT NULL,
  warehouse_id uuid NOT NULL,
  status document_status NOT NULL DEFAULT 'DRAFT',
  idempotency_key varchar(120) NOT NULL,
  total numeric(19,4) NOT NULL DEFAULT 0,
  notes text,
  created_by uuid NOT NULL REFERENCES users(id),
  confirmed_by uuid REFERENCES users(id),
  confirmed_at timestamptz,
  canceled_by uuid REFERENCES users(id),
  canceled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT purchase_returns_org_id_uq UNIQUE (organization_id, id),
  CONSTRAINT purchase_returns_org_number_uq UNIQUE (organization_id, number),
  CONSTRAINT purchase_returns_org_key_uq UNIQUE (organization_id, idempotency_key),
  CONSTRAINT purchase_returns_order_tenant_fk FOREIGN KEY (organization_id, purchase_order_id)
    REFERENCES purchase_orders (organization_id, id),
  CONSTRAINT purchase_returns_warehouse_tenant_fk FOREIGN KEY (organization_id, warehouse_id)
    REFERENCES warehouses (organization_id, id),
  CONSTRAINT purchase_returns_total_ck CHECK (total >= 0)
);
CREATE INDEX purchase_returns_org_status_idx ON purchase_returns (organization_id, status);
CREATE INDEX purchase_returns_org_order_idx ON purchase_returns (organization_id, purchase_order_id);

CREATE TABLE purchase_return_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  purchase_return_id uuid NOT NULL,
  product_id uuid NOT NULL,
  quantity numeric(19,4) NOT NULL,
  unit_cost numeric(19,4) NOT NULL,
  line_total numeric(19,4) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT purchase_return_items_org_return_product_uq UNIQUE (organization_id, purchase_return_id, product_id),
  CONSTRAINT purchase_return_items_return_tenant_fk FOREIGN KEY (organization_id, purchase_return_id)
    REFERENCES purchase_returns (organization_id, id) ON DELETE CASCADE,
  CONSTRAINT purchase_return_items_product_tenant_fk FOREIGN KEY (organization_id, product_id)
    REFERENCES products (organization_id, id),
  CONSTRAINT purchase_return_items_quantity_ck CHECK (quantity > 0),
  CONSTRAINT purchase_return_items_cost_ck CHECK (unit_cost >= 0 AND line_total >= 0)
);
CREATE INDEX purchase_return_items_return_idx ON purchase_return_items (organization_id, purchase_return_id);
