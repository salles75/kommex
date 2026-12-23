-- A API e o painel entram como dono das tabelas e não passam pelo RLS.
-- No Supabase, anon e authenticated recebiam acesso total ao schema public por padrão.
-- Nenhuma tela usa a API REST do Supabase (ADR-0003), então esses papéis ficam sem acesso.

DO $$
DECLARE
  target text;
BEGIN
  FOREACH target IN ARRAY ARRAY[
    'platform_operators', 'app_schema_migrations', 'stock_balances', 'stock_positions',
    'sales_order_sequences', 'fiscal_number_sequences', 'marketplace_stock_outbox',
    'marketplace_media', 'notifications', 'printers', 'sync_outbox', 'sync_state',
    'sync_conflicts', 'sync_control', 'installation_stamp', 'backup_runs', 'backup_settings'
  ]
  LOOP
    IF to_regclass(format('public.%I', target)) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', target);
    END IF;
  END LOOP;

  FOREACH target IN ARRAY ARRAY['anon', 'authenticated']
  LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = target) THEN
      EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM %I', target);
      EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM %I', target);
      EXECUTE format('REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM %I', target);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM %I', target);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM %I', target);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM %I', target);
    END IF;
  END LOOP;
END;
$$;

-- Funções são executáveis por PUBLIC por padrão; o RPC do Supabase usa esse direito.
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
