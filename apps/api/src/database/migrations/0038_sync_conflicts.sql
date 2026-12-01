-- RLS vale para quem não é dono da tabela. A API local é dona e continua enxergando tudo.
-- O papel kommex_sync, na nuvem, só vê a organização da transação.
-- Série de pedido e de nota passa a contar por instalação, para dois caixas offline não repetirem o número.

DO $$
DECLARE
  target text;
  using_sql text;
  check_sql text;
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
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', target);
    EXECUTE format('DROP POLICY IF EXISTS kommex_sync_tenant ON %I', target);
    IF target = 'organizations' THEN
      using_sql := 'id::text = current_setting(''app.organization_id'', true)';
      check_sql := using_sql;
    ELSIF target = 'users' THEN
      using_sql := 'EXISTS (SELECT 1 FROM organization_memberships m WHERE m.user_id = users.id AND m.organization_id::text = current_setting(''app.organization_id'', true))';
      check_sql := 'NOT EXISTS (SELECT 1 FROM organization_memberships m WHERE m.user_id = users.id AND m.organization_id::text IS DISTINCT FROM current_setting(''app.organization_id'', true))';
    ELSE
      using_sql := 'organization_id::text = current_setting(''app.organization_id'', true)';
      check_sql := using_sql;
    END IF;
    EXECUTE format(
      'CREATE POLICY kommex_sync_tenant ON %I FOR ALL TO PUBLIC USING (%s) WITH CHECK (%s)',
      target,
      using_sql,
      check_sql
    );
  END LOOP;
END;
$$;

ALTER TABLE sales_order_sequences
  ADD COLUMN device_id uuid NOT NULL DEFAULT '00000000-0000-0000-0000-000000000000';

ALTER TABLE sales_order_sequences DROP CONSTRAINT sales_order_sequences_pkey;

ALTER TABLE sales_order_sequences
  ADD PRIMARY KEY (organization_id, device_id);

ALTER TABLE fiscal_number_sequences
  ADD COLUMN device_id uuid NOT NULL DEFAULT '00000000-0000-0000-0000-000000000000';

ALTER TABLE fiscal_number_sequences DROP CONSTRAINT fiscal_number_sequences_pkey;

ALTER TABLE fiscal_number_sequences
  ADD PRIMARY KEY (organization_id, branch_id, kind, series, device_id);
