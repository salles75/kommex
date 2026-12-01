-- Colunas de réplica e tabelas de controle. Nada aqui apaga dado existente.
-- replica_synced_at nulo = a linha ainda precisa ir para a nuvem.
-- O nome não é synced_at porque o anúncio do marketplace já usa essa coluna.

CREATE TABLE sync_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid,
  table_name text NOT NULL,
  record_id uuid NOT NULL,
  operation text NOT NULL,
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  attempts integer NOT NULL DEFAULT 0,
  last_error text,
  status text NOT NULL DEFAULT 'pendente',
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sync_outbox_operation_ck CHECK (operation IN ('INSERT', 'UPDATE', 'DELETE')),
  CONSTRAINT sync_outbox_status_ck CHECK (status IN ('pendente', 'enviado', 'erro'))
);

CREATE INDEX sync_outbox_pending_idx ON sync_outbox (status, next_attempt_at, created_at);

CREATE TABLE sync_state (
  table_name text PRIMARY KEY,
  cursor_at timestamptz NOT NULL DEFAULT 'epoch',
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sync_conflicts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid,
  table_name text NOT NULL,
  record_id uuid NOT NULL,
  local_payload jsonb,
  remote_payload jsonb,
  reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX sync_conflicts_created_idx ON sync_conflicts (created_at);

CREATE OR REPLACE FUNCTION kommex_add_sync_columns(target text) RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = target AND column_name = 'created_at'
  ) THEN
    EXECUTE format('ALTER TABLE %I ADD COLUMN created_at timestamptz NOT NULL DEFAULT now()', target);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = target AND column_name = 'updated_at'
  ) THEN
    EXECUTE format('ALTER TABLE %I ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now()', target);
  END IF;
  EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS deleted_at timestamptz', target);
  EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS device_id uuid', target);
  EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1', target);
  EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS replica_synced_at timestamptz', target);
  EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON %I (updated_at)', target || '_sync_updated_idx', target);
END;
$$;

DO $$
DECLARE
  target text;
BEGIN
  FOREACH target IN ARRAY ARRAY[
    'organizations', 'branches', 'users', 'organization_roles', 'organization_memberships',
    'customers', 'suppliers', 'products', 'product_packages', 'price_lists', 'price_list_items',
    'price_quantity_breaks', 'warehouses', 'warehouse_locations', 'printers',
    'inventory_movements', 'inventory_transfers', 'inventory_transfer_items',
    'inventory_counts', 'inventory_count_items',
    'sales_orders', 'sales_order_items', 'sales_returns', 'sales_return_items',
    'purchase_orders', 'purchase_order_items', 'purchase_returns', 'purchase_return_items',
    'picking_tasks', 'picking_task_items', 'shipments',
    'cash_registers', 'cash_sessions', 'cash_movements', 'sale_payments', 'store_vouchers',
    'receivables', 'payables',
    'fiscal_certificates', 'fiscal_documents', 'fiscal_document_items', 'fiscal_corrections',
    'marketplace_accounts', 'marketplace_apps', 'marketplace_listings', 'marketplace_order_imports',
    'audit_events'
  ]
  LOOP
    PERFORM kommex_add_sync_columns(target);
  END LOOP;
END;
$$;

-- Atualiza versão e data. A réplica liga kommex.sync_apply para não recontar a linha que acabou de chegar.
CREATE OR REPLACE FUNCTION kommex_touch_row()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  device text;
BEGIN
  IF current_setting('kommex.sync_apply', true) = '1' THEN
    RETURN NEW;
  END IF;
  device := current_setting('kommex.device_id', true);
  IF TG_OP = 'INSERT' THEN
    IF NEW.version IS NULL OR NEW.version < 1 THEN
      NEW.version := 1;
    END IF;
    IF NEW.created_at IS NULL THEN
      NEW.created_at := now();
    END IF;
    IF NEW.updated_at IS NULL THEN
      NEW.updated_at := now();
    END IF;
  ELSE
    NEW.updated_at := now();
    NEW.version := COALESCE(OLD.version, 0) + 1;
    NEW.replica_synced_at := NULL;
  END IF;
  IF NEW.device_id IS NULL AND device ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    NEW.device_id := device::uuid;
  END IF;
  RETURN NEW;
END;
$$;
