-- Migration: WMS Conference (Packing Check)
-- Adds conference step between picking completion and shipment
-- Operator must re-scan items to verify picked quantities before shipping

-- Add CHECKED status to picking_task_status enum
ALTER TYPE picking_task_status ADD VALUE IF NOT EXISTS 'CHECKED';

-- Add checked_at timestamp to picking_tasks
ALTER TABLE picking_tasks
ADD COLUMN IF NOT EXISTS checked_at timestamp with time zone;

-- Add checked_quantity to picking_task_items
-- Tracks quantity verified during conference step
ALTER TABLE picking_task_items
ADD COLUMN IF NOT EXISTS checked_quantity numeric(15, 4) NOT NULL DEFAULT 0;

-- Add check constraint: checked_quantity must be non-negative
ALTER TABLE picking_task_items
ADD CONSTRAINT picking_task_items_checked_quantity_ck
CHECK (checked_quantity >= 0);

-- Comment documenting the conference workflow
COMMENT ON COLUMN picking_tasks.checked_at IS 'Timestamp when conference (packing check) was completed';
COMMENT ON COLUMN picking_task_items.checked_quantity IS 'Quantity verified during conference step (re-scan after picking)';
