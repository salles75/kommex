CREATE TYPE supplier_status AS ENUM ('ACTIVE', 'INACTIVE', 'BLOCKED');
CREATE TYPE purchase_order_status AS ENUM ('DRAFT', 'APPROVED', 'RECEIVED', 'CANCELED');

CREATE TABLE suppliers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  code varchar(40) NOT NULL
    DEFAULT ('S-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))),
  kind customer_kind NOT NULL DEFAULT 'COMPANY',
  name varchar(160) NOT NULL,
  trade_name varchar(160),
  document varchar(40),
  state_registration varchar(40),
  municipal_registration varchar(40),
  tax_payer_type customer_tax_payer_type NOT NULL DEFAULT 'NON_CONTRIBUTOR',
  contact_name varchar(160),
  email varchar(254),
  phone varchar(40),
  mobile varchar(40),
  zip_code varchar(20),
  street varchar(160),
  number varchar(30),
  complement varchar(120),
  district varchar(120),
  city varchar(120),
  state varchar(80),
  country varchar(80) NOT NULL DEFAULT 'Brasil',
  notes text,
  status supplier_status NOT NULL DEFAULT 'ACTIVE',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT suppliers_org_id_uq UNIQUE (organization_id, id),
  CONSTRAINT suppliers_org_code_uq UNIQUE (organization_id, code)
);
CREATE UNIQUE INDEX suppliers_org_document_uq
  ON suppliers (organization_id, document)
  WHERE document IS NOT NULL;
CREATE INDEX suppliers_org_name_idx ON suppliers (organization_id, name);
CREATE INDEX suppliers_org_status_idx ON suppliers (organization_id, status);

CREATE TABLE purchase_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  number varchar(40) NOT NULL
    DEFAULT ('PO-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))),
  supplier_id uuid NOT NULL,
  warehouse_id uuid NOT NULL,
  status purchase_order_status NOT NULL DEFAULT 'DRAFT',
  idempotency_key varchar(120) NOT NULL,
  total numeric(19,4) NOT NULL DEFAULT 0,
  notes text,
  created_by uuid NOT NULL REFERENCES users(id),
  approved_by uuid REFERENCES users(id),
  approved_at timestamptz,
  received_by uuid REFERENCES users(id),
  received_at timestamptz,
  canceled_by uuid REFERENCES users(id),
  canceled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT purchase_orders_org_id_uq UNIQUE (organization_id, id),
  CONSTRAINT purchase_orders_org_number_uq UNIQUE (organization_id, number),
  CONSTRAINT purchase_orders_org_key_uq UNIQUE (organization_id, idempotency_key),
  CONSTRAINT purchase_orders_supplier_tenant_fk FOREIGN KEY (organization_id, supplier_id)
    REFERENCES suppliers (organization_id, id),
  CONSTRAINT purchase_orders_warehouse_tenant_fk FOREIGN KEY (organization_id, warehouse_id)
    REFERENCES warehouses (organization_id, id),
  CONSTRAINT purchase_orders_total_ck CHECK (total >= 0)
);
CREATE INDEX purchase_orders_org_status_idx ON purchase_orders (organization_id, status);
CREATE INDEX purchase_orders_org_supplier_idx ON purchase_orders (organization_id, supplier_id);

CREATE TABLE purchase_order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  purchase_order_id uuid NOT NULL,
  product_id uuid NOT NULL,
  quantity numeric(19,4) NOT NULL,
  unit_cost numeric(19,4) NOT NULL,
  line_total numeric(19,4) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT purchase_order_items_org_order_product_uq
    UNIQUE (organization_id, purchase_order_id, product_id),
  CONSTRAINT purchase_order_items_order_tenant_fk
    FOREIGN KEY (organization_id, purchase_order_id)
    REFERENCES purchase_orders (organization_id, id) ON DELETE CASCADE,
  CONSTRAINT purchase_order_items_product_tenant_fk FOREIGN KEY (organization_id, product_id)
    REFERENCES products (organization_id, id),
  CONSTRAINT purchase_order_items_quantity_ck CHECK (quantity > 0),
  CONSTRAINT purchase_order_items_cost_ck CHECK (unit_cost >= 0 AND line_total >= 0)
);
CREATE INDEX purchase_order_items_order_idx
  ON purchase_order_items (organization_id, purchase_order_id);
