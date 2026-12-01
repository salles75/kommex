-- A fila nasce na mesma transação da escrita. Sem nuvem, a venda continua e fica pendente.

CREATE OR REPLACE FUNCTION kommex_enqueue_sync()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  body jsonb;
  row_id uuid;
  org_id uuid;
  op text;
BEGIN
  IF current_setting('kommex.sync_apply', true) = '1' THEN
    IF TG_OP = 'DELETE' THEN
      RETURN OLD;
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    op := 'DELETE';
    body := to_jsonb(OLD);
    row_id := OLD.id;
  ELSE
    op := TG_OP;
    body := to_jsonb(NEW);
    row_id := NEW.id;
  END IF;
  -- A foto do anúncio é binária e não viaja nesta fila.
  body := body - 'bytes';
  org_id := NULLIF(body->>'organization_id', '')::uuid;
  IF org_id IS NULL AND TG_TABLE_NAME = 'organizations' THEN
    org_id := row_id;
  END IF;
  INSERT INTO sync_outbox (organization_id, table_name, record_id, operation, payload)
  VALUES (org_id, TG_TABLE_NAME, row_id, op, body);
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION kommex_upsert_row(target_table text, payload jsonb, op text)
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  assignments text;
BEGIN
  IF op = 'DELETE' THEN
    EXECUTE format('DELETE FROM %I WHERE id = $1', target_table) USING (payload->>'id')::uuid;
    RETURN;
  END IF;
  SELECT string_agg(format('%I = excluded.%I', column_name, column_name), ', ' ORDER BY ordinal_position)
    INTO assignments
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = target_table
    AND column_name <> 'id'
    AND is_generated = 'NEVER';
  EXECUTE format(
    'INSERT INTO %I SELECT (json_populate_record(NULL::%I, $1)).* ON CONFLICT (id) DO UPDATE SET %s',
    target_table,
    target_table,
    assignments
  ) USING payload;
END;
$$;

-- Soma o movimento ao saldo. Não grava um saldo vindo de outro computador por cima do local.
CREATE OR REPLACE FUNCTION kommex_apply_movement_delta(payload jsonb)
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  next_quantity numeric;
BEGIN
  INSERT INTO stock_balances (organization_id, warehouse_id, product_id, quantity, reserved_quantity, updated_at)
  VALUES (
    (payload->>'organization_id')::uuid,
    (payload->>'warehouse_id')::uuid,
    (payload->>'product_id')::uuid,
    (payload->>'quantity')::numeric,
    0,
    now()
  )
  ON CONFLICT (organization_id, warehouse_id, product_id)
  DO UPDATE SET
    quantity = stock_balances.quantity + EXCLUDED.quantity,
    updated_at = now()
  RETURNING quantity INTO next_quantity;
  IF next_quantity < 0 THEN
    RAISE EXCEPTION 'Saldo insuficiente ao aplicar movimento %', payload->>'id';
  END IF;
END;
$$;

DO $$
DECLARE
  target text;
BEGIN
  FOREACH target IN ARRAY ARRAY[
    'organizations', 'branches', 'users', 'organization_roles', 'organization_memberships',
    'customers', 'suppliers', 'products', 'product_packages', 'price_lists', 'price_list_items',
    'price_quantity_breaks', 'warehouses', 'warehouse_locations',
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
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON %I', target || '_sync_touch', target);
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION kommex_touch_row()',
      target || '_sync_touch',
      target
    );
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON %I', target || '_sync_enqueue', target);
    EXECUTE format(
      'CREATE TRIGGER %I AFTER INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION kommex_enqueue_sync()',
      target || '_sync_enqueue',
      target
    );
  END LOOP;
END;
$$;
