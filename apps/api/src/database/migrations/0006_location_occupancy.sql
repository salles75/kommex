CREATE TYPE location_occupancy_mode AS ENUM ('SHARED', 'EXCLUSIVE');

ALTER TABLE warehouse_locations
  ADD COLUMN occupancy_mode location_occupancy_mode NOT NULL DEFAULT 'SHARED',
  ADD COLUMN capacity_quantity numeric(19, 4);

ALTER TABLE warehouse_locations
  ADD CONSTRAINT warehouse_locations_capacity_quantity_ck
  CHECK (capacity_quantity IS NULL OR capacity_quantity > 0);
