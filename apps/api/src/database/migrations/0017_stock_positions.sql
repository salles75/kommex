ALTER TABLE purchase_order_items
  ADD COLUMN lot_code varchar(80),
  ADD COLUMN expires_on date;

ALTER TABLE purchase_order_items
  ADD CONSTRAINT purchase_order_items_lot_code_ck
  CHECK (lot_code IS NULL OR length(btrim(lot_code)) > 0);

ALTER TABLE inventory_movements
  ADD COLUMN lot_code varchar(80),
  ADD COLUMN expires_on date;

ALTER TABLE inventory_movements
  ADD CONSTRAINT inventory_movements_lot_code_ck
  CHECK (lot_code IS NULL OR length(btrim(lot_code)) > 0);

ALTER TABLE picking_task_items
  ADD COLUMN lot_code varchar(80) NOT NULL DEFAULT '',
  ADD COLUMN expires_on date;

ALTER TABLE picking_task_items
  ADD CONSTRAINT picking_task_items_lot_code_ck
  CHECK (lot_code = '' OR length(btrim(lot_code)) > 0);

ALTER TABLE picking_task_items
  DROP CONSTRAINT IF EXISTS picking_task_items_org_task_product_uq;

DROP INDEX IF EXISTS picking_task_items_org_task_product_uq;

CREATE UNIQUE INDEX picking_task_items_org_task_place_uq
  ON picking_task_items (organization_id, picking_task_id, product_id, location_id, lot_code);

CREATE TABLE stock_positions (
  organization_id uuid NOT NULL REFERENCES organizations(id),
  warehouse_id uuid NOT NULL,
  product_id uuid NOT NULL,
  location_id uuid NOT NULL,
  lot_code varchar(80) NOT NULL DEFAULT '',
  expires_on date,
  quantity numeric(19, 4) NOT NULL DEFAULT 0,
  received_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, warehouse_id, product_id, location_id, lot_code),
  CONSTRAINT stock_positions_balance_fk
    FOREIGN KEY (organization_id, warehouse_id, product_id)
    REFERENCES stock_balances (organization_id, warehouse_id, product_id),
  CONSTRAINT stock_positions_location_fk
    FOREIGN KEY (organization_id, warehouse_id, location_id)
    REFERENCES warehouse_locations (organization_id, warehouse_id, id),
  CONSTRAINT stock_positions_quantity_ck CHECK (quantity >= 0),
  CONSTRAINT stock_positions_lot_code_ck CHECK (lot_code = '' OR length(btrim(lot_code)) > 0)
);

CREATE INDEX stock_positions_org_wh_product_idx
  ON stock_positions (organization_id, warehouse_id, product_id);

CREATE INDEX stock_positions_expiry_idx
  ON stock_positions (organization_id, expires_on)
  WHERE expires_on IS NOT NULL AND quantity > 0;

INSERT INTO stock_positions (
  organization_id,
  warehouse_id,
  product_id,
  location_id,
  lot_code,
  quantity
)
SELECT organization_id, warehouse_id, product_id, location_id, '', quantity
FROM stock_balances
WHERE location_id IS NOT NULL
  AND quantity > 0;
