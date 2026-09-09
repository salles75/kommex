CREATE TYPE minimum_stock_mode AS ENUM ('AUTOMATIC', 'MANUAL');
CREATE TYPE inventory_storage_type AS ENUM (
  'GENERAL',
  'PICKING',
  'BULK',
  'RECEIVING',
  'QUARANTINE',
  'RETURNS',
  'COLD',
  'HIGH_VALUE'
);

ALTER TABLE products
  ALTER COLUMN sku SET DEFAULT ('P-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)));

ALTER TABLE products
  ADD COLUMN minimum_stock_mode minimum_stock_mode NOT NULL DEFAULT 'AUTOMATIC',
  ADD COLUMN coverage_days integer,
  ADD COLUMN preferred_storage_type inventory_storage_type,
  ADD COLUMN preferred_location_id uuid;

UPDATE products
SET minimum_stock_mode = 'MANUAL'
WHERE minimum_stock IS NOT NULL;

ALTER TABLE products
  ADD CONSTRAINT products_coverage_days_ck
  CHECK (coverage_days IS NULL OR (coverage_days >= 1 AND coverage_days <= 365));

CREATE TABLE warehouse_locations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  warehouse_id uuid NOT NULL,
  code varchar(40) NOT NULL,
  name varchar(160) NOT NULL,
  storage_type inventory_storage_type NOT NULL DEFAULT 'GENERAL',
  aisle varchar(40),
  rack varchar(40),
  shelf varchar(40),
  bin varchar(40),
  is_default boolean NOT NULL DEFAULT false,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT warehouse_locations_org_id_uq UNIQUE (organization_id, id),
  CONSTRAINT warehouse_locations_org_wh_id_uq UNIQUE (organization_id, warehouse_id, id),
  CONSTRAINT warehouse_locations_org_wh_code_uq UNIQUE (organization_id, warehouse_id, code),
  CONSTRAINT warehouse_locations_warehouse_tenant_fk FOREIGN KEY (organization_id, warehouse_id)
    REFERENCES warehouses (organization_id, id)
);
CREATE UNIQUE INDEX warehouse_locations_org_wh_default_uq
  ON warehouse_locations (organization_id, warehouse_id)
  WHERE is_default;
CREATE INDEX warehouse_locations_org_wh_idx ON warehouse_locations (organization_id, warehouse_id);

ALTER TABLE products
  ADD CONSTRAINT products_preferred_location_tenant_fk
  FOREIGN KEY (organization_id, preferred_location_id)
  REFERENCES warehouse_locations (organization_id, id);

ALTER TABLE stock_balances
  ADD COLUMN location_id uuid;

ALTER TABLE stock_balances
  ADD CONSTRAINT stock_balances_location_tenant_fk
  FOREIGN KEY (organization_id, warehouse_id, location_id)
  REFERENCES warehouse_locations (organization_id, warehouse_id, id);

ALTER TABLE inventory_movements
  ADD COLUMN location_id uuid;

ALTER TABLE inventory_movements
  ADD CONSTRAINT inventory_movements_location_tenant_fk
  FOREIGN KEY (organization_id, warehouse_id, location_id)
  REFERENCES warehouse_locations (organization_id, warehouse_id, id);

ALTER TABLE purchase_orders
  ADD COLUMN nfe_access_key varchar(44),
  ADD COLUMN nfe_number varchar(20),
  ADD COLUMN nfe_series varchar(10),
  ADD COLUMN nfe_issued_at timestamptz,
  ADD COLUMN nfe_xml_sha256 varchar(64);

CREATE UNIQUE INDEX purchase_orders_org_nfe_key_uq
  ON purchase_orders (organization_id, nfe_access_key)
  WHERE nfe_access_key IS NOT NULL;
