-- Add new sales order states for WMS workflow
ALTER TYPE sales_order_status ADD VALUE IF NOT EXISTS 'RESERVED';
ALTER TYPE sales_order_status ADD VALUE IF NOT EXISTS 'PICKING';
ALTER TYPE sales_order_status ADD VALUE IF NOT EXISTS 'SHIPPED';

-- Picking task status enum
CREATE TYPE picking_task_status AS ENUM ('PENDING', 'IN_PROGRESS', 'COMPLETED', 'CANCELED');

-- Picking tasks table
CREATE TABLE picking_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  number varchar(40) NOT NULL
    DEFAULT ('PT-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))),
  sales_order_id uuid NOT NULL,
  warehouse_id uuid NOT NULL,
  status picking_task_status NOT NULL DEFAULT 'PENDING',
  assigned_to uuid REFERENCES users(id),
  assigned_at timestamptz,
  started_at timestamptz,
  completed_at timestamptz,
  canceled_at timestamptz,
  notes text,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT picking_tasks_org_id_uq UNIQUE (organization_id, id),
  CONSTRAINT picking_tasks_org_number_uq UNIQUE (organization_id, number),
  CONSTRAINT picking_tasks_order_tenant_fk FOREIGN KEY (organization_id, sales_order_id)
    REFERENCES sales_orders (organization_id, id),
  CONSTRAINT picking_tasks_warehouse_tenant_fk FOREIGN KEY (organization_id, warehouse_id)
    REFERENCES warehouses (organization_id, id)
);
CREATE INDEX picking_tasks_org_status_idx ON picking_tasks (organization_id, status);
CREATE INDEX picking_tasks_org_order_idx ON picking_tasks (organization_id, sales_order_id);
CREATE INDEX picking_tasks_assigned_to_idx ON picking_tasks (organization_id, assigned_to)
  WHERE assigned_to IS NOT NULL;

-- Picking task items table
CREATE TABLE picking_task_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  picking_task_id uuid NOT NULL,
  product_id uuid NOT NULL,
  location_id uuid,
  requested_quantity numeric(19,4) NOT NULL,
  picked_quantity numeric(19,4) NOT NULL DEFAULT 0,
  sku varchar(100),
  ean varchar(14),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT picking_task_items_org_task_product_uq UNIQUE (organization_id, picking_task_id, product_id),
  CONSTRAINT picking_task_items_task_tenant_fk FOREIGN KEY (organization_id, picking_task_id)
    REFERENCES picking_tasks (organization_id, id) ON DELETE CASCADE,
  CONSTRAINT picking_task_items_product_tenant_fk FOREIGN KEY (organization_id, product_id)
    REFERENCES products (organization_id, id),
  CONSTRAINT picking_task_items_location_tenant_fk FOREIGN KEY (organization_id, location_id)
    REFERENCES warehouse_locations (organization_id, id),
  CONSTRAINT picking_task_items_requested_quantity_ck CHECK (requested_quantity > 0),
  CONSTRAINT picking_task_items_picked_quantity_ck CHECK (picked_quantity >= 0 AND picked_quantity <= requested_quantity * 1.1)
);
CREATE INDEX picking_task_items_task_idx ON picking_task_items (organization_id, picking_task_id);

-- Shipments table
CREATE TABLE shipments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  number varchar(40) NOT NULL
    DEFAULT ('SH-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))),
  sales_order_id uuid NOT NULL,
  picking_task_id uuid NOT NULL,
  warehouse_id uuid NOT NULL,
  shipped_at timestamptz NOT NULL DEFAULT now(),
  shipped_by uuid NOT NULL REFERENCES users(id),
  tracking_code varchar(100),
  carrier_name varchar(160),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT shipments_org_id_uq UNIQUE (organization_id, id),
  CONSTRAINT shipments_org_number_uq UNIQUE (organization_id, number),
  CONSTRAINT shipments_order_tenant_fk FOREIGN KEY (organization_id, sales_order_id)
    REFERENCES sales_orders (organization_id, id),
  CONSTRAINT shipments_task_tenant_fk FOREIGN KEY (organization_id, picking_task_id)
    REFERENCES picking_tasks (organization_id, id),
  CONSTRAINT shipments_warehouse_tenant_fk FOREIGN KEY (organization_id, warehouse_id)
    REFERENCES warehouses (organization_id, id)
);
CREATE INDEX shipments_org_order_idx ON shipments (organization_id, sales_order_id);
CREATE INDEX shipments_org_task_idx ON shipments (organization_id, picking_task_id);
CREATE INDEX shipments_org_shipped_at_idx ON shipments (organization_id, shipped_at DESC);
