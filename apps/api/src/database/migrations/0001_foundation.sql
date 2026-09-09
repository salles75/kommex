CREATE TYPE membership_role AS ENUM ('OWNER', 'ADMIN', 'MEMBER');
CREATE TYPE inventory_movement_type AS ENUM ('RECEIPT', 'ADJUSTMENT', 'SALE');
CREATE TYPE sales_order_status AS ENUM ('DRAFT', 'CONFIRMED');

CREATE TABLE organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name varchar(160) NOT NULL,
  slug varchar(80) NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT organizations_slug_lower_ck CHECK (slug = lower(slug))
);
CREATE UNIQUE INDEX organizations_slug_uq ON organizations (slug);

CREATE TABLE branches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  name varchar(160) NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT branches_org_id_uq UNIQUE (organization_id, id),
  CONSTRAINT branches_org_name_uq UNIQUE (organization_id, name)
);
CREATE INDEX branches_org_idx ON branches (organization_id);

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name varchar(160) NOT NULL,
  email varchar(254) NOT NULL,
  password_hash text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT users_email_lower_ck CHECK (email = lower(email))
);
CREATE UNIQUE INDEX users_email_uq ON users (email);

CREATE TABLE organization_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  user_id uuid NOT NULL REFERENCES users(id),
  role membership_role NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT memberships_org_user_uq UNIQUE (organization_id, user_id)
);
CREATE INDEX memberships_user_idx ON organization_memberships (user_id);
CREATE INDEX memberships_org_idx ON organization_memberships (organization_id);

CREATE TABLE customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  name varchar(160) NOT NULL,
  email varchar(254),
  phone varchar(40),
  document varchar(40),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT customers_org_id_uq UNIQUE (organization_id, id)
);
CREATE INDEX customers_org_idx ON customers (organization_id);
CREATE UNIQUE INDEX customers_org_document_uq ON customers (organization_id, document) WHERE document IS NOT NULL;

CREATE TABLE products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  sku varchar(80) NOT NULL,
  name varchar(160) NOT NULL,
  description text,
  price numeric(19,4) NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT products_org_id_uq UNIQUE (organization_id, id),
  CONSTRAINT products_org_sku_uq UNIQUE (organization_id, sku),
  CONSTRAINT products_price_ck CHECK (price >= 0)
);
CREATE INDEX products_org_idx ON products (organization_id);

CREATE TABLE warehouses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  branch_id uuid NOT NULL,
  name varchar(160) NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT warehouses_org_id_uq UNIQUE (organization_id, id),
  CONSTRAINT warehouses_org_name_uq UNIQUE (organization_id, name),
  CONSTRAINT warehouses_branch_tenant_fk FOREIGN KEY (organization_id, branch_id)
    REFERENCES branches (organization_id, id)
);
CREATE INDEX warehouses_org_idx ON warehouses (organization_id);

CREATE TABLE stock_balances (
  organization_id uuid NOT NULL REFERENCES organizations(id),
  warehouse_id uuid NOT NULL,
  product_id uuid NOT NULL,
  quantity numeric(19,4) NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT stock_balances_pk PRIMARY KEY (organization_id, warehouse_id, product_id),
  CONSTRAINT stock_balances_warehouse_tenant_fk FOREIGN KEY (organization_id, warehouse_id)
    REFERENCES warehouses (organization_id, id),
  CONSTRAINT stock_balances_product_tenant_fk FOREIGN KEY (organization_id, product_id)
    REFERENCES products (organization_id, id),
  CONSTRAINT stock_balances_non_negative_ck CHECK (quantity >= 0)
);

CREATE TABLE inventory_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  warehouse_id uuid NOT NULL,
  product_id uuid NOT NULL,
  type inventory_movement_type NOT NULL,
  quantity numeric(19,4) NOT NULL,
  idempotency_key varchar(120) NOT NULL,
  reason varchar(240) NOT NULL,
  reference_id uuid,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT inventory_movements_org_key_uq UNIQUE (organization_id, idempotency_key),
  CONSTRAINT inventory_movements_warehouse_tenant_fk FOREIGN KEY (organization_id, warehouse_id)
    REFERENCES warehouses (organization_id, id),
  CONSTRAINT inventory_movements_product_tenant_fk FOREIGN KEY (organization_id, product_id)
    REFERENCES products (organization_id, id),
  CONSTRAINT inventory_movements_quantity_ck CHECK (quantity <> 0)
);
CREATE INDEX inventory_movements_org_product_idx
  ON inventory_movements (organization_id, product_id, created_at);

CREATE TABLE sales_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  warehouse_id uuid NOT NULL,
  customer_id uuid,
  status sales_order_status NOT NULL DEFAULT 'DRAFT',
  idempotency_key varchar(120) NOT NULL,
  total numeric(19,4) NOT NULL DEFAULT 0,
  created_by uuid NOT NULL REFERENCES users(id),
  confirmed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sales_orders_org_id_uq UNIQUE (organization_id, id),
  CONSTRAINT sales_orders_org_key_uq UNIQUE (organization_id, idempotency_key),
  CONSTRAINT sales_orders_warehouse_tenant_fk FOREIGN KEY (organization_id, warehouse_id)
    REFERENCES warehouses (organization_id, id),
  CONSTRAINT sales_orders_customer_tenant_fk FOREIGN KEY (organization_id, customer_id)
    REFERENCES customers (organization_id, id),
  CONSTRAINT sales_orders_total_ck CHECK (total >= 0)
);
CREATE INDEX sales_orders_org_status_idx ON sales_orders (organization_id, status);

CREATE TABLE sales_order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  sales_order_id uuid NOT NULL,
  product_id uuid NOT NULL,
  quantity numeric(19,4) NOT NULL,
  unit_price numeric(19,4) NOT NULL,
  line_total numeric(19,4) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sales_order_items_org_order_product_uq UNIQUE (organization_id, sales_order_id, product_id),
  CONSTRAINT sales_order_items_order_tenant_fk FOREIGN KEY (organization_id, sales_order_id)
    REFERENCES sales_orders (organization_id, id) ON DELETE CASCADE,
  CONSTRAINT sales_order_items_product_tenant_fk FOREIGN KEY (organization_id, product_id)
    REFERENCES products (organization_id, id),
  CONSTRAINT sales_order_items_quantity_ck CHECK (quantity > 0),
  CONSTRAINT sales_order_items_price_ck CHECK (unit_price >= 0 AND line_total >= 0)
);
CREATE INDEX sales_order_items_order_idx ON sales_order_items (organization_id, sales_order_id);

CREATE TABLE audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  actor_user_id uuid REFERENCES users(id),
  action varchar(100) NOT NULL,
  entity_type varchar(100) NOT NULL,
  entity_id uuid,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_events_org_created_idx ON audit_events (organization_id, created_at);

CREATE FUNCTION prevent_immutable_ledger_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
END;
$$;

CREATE TRIGGER inventory_movements_immutable
BEFORE UPDATE OR DELETE ON inventory_movements
FOR EACH ROW EXECUTE FUNCTION prevent_immutable_ledger_change();

CREATE TRIGGER audit_events_immutable
BEFORE UPDATE OR DELETE ON audit_events
FOR EACH ROW EXECUTE FUNCTION prevent_immutable_ledger_change();
