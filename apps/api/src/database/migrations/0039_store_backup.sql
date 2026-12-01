-- Um pedido confirmado só pode ser pago uma vez na nuvem.
-- Backup, carimbo da instalação e o controle do worker ficam neste computador.

CREATE TABLE sales_order_settlements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id),
  sales_order_id uuid NOT NULL,
  CONSTRAINT sales_order_settlements_order_uq UNIQUE (organization_id, sales_order_id),
  CONSTRAINT sales_order_settlements_order_fk
    FOREIGN KEY (organization_id, sales_order_id)
    REFERENCES sales_orders (organization_id, id)
);

SELECT kommex_add_sync_columns('sales_order_settlements');

DROP TRIGGER IF EXISTS sales_order_settlements_sync_touch ON sales_order_settlements;
CREATE TRIGGER sales_order_settlements_sync_touch
  BEFORE INSERT OR UPDATE ON sales_order_settlements
  FOR EACH ROW EXECUTE FUNCTION kommex_touch_row();

DROP TRIGGER IF EXISTS sales_order_settlements_sync_enqueue ON sales_order_settlements;
CREATE TRIGGER sales_order_settlements_sync_enqueue
  AFTER INSERT OR UPDATE OR DELETE ON sales_order_settlements
  FOR EACH ROW EXECUTE FUNCTION kommex_enqueue_sync();

ALTER TABLE sales_order_settlements ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS kommex_sync_tenant ON sales_order_settlements;
CREATE POLICY kommex_sync_tenant ON sales_order_settlements
  FOR ALL TO PUBLIC
  USING (organization_id::text = current_setting('app.organization_id', true))
  WITH CHECK (organization_id::text = current_setting('app.organization_id', true));

CREATE OR REPLACE FUNCTION kommex_reject_duplicate_payment() RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  writer uuid;
BEGIN
  IF current_setting('kommex.sync_apply', true) = '1' THEN
    writer := COALESCE(NEW.device_id, '00000000-0000-0000-0000-000000000000'::uuid);
  ELSE
    writer := COALESCE(
      NULLIF(current_setting('kommex.device_id', true), ''),
      '00000000-0000-0000-0000-000000000000'
    )::uuid;
  END IF;
  IF EXISTS (
    SELECT 1 FROM sale_payments
    WHERE organization_id = NEW.organization_id
      AND sales_order_id = NEW.sales_order_id
      AND id <> NEW.id
      AND COALESCE(device_id, '00000000-0000-0000-0000-000000000000'::uuid) IS DISTINCT FROM writer
  ) OR EXISTS (
    SELECT 1 FROM sales_order_settlements
    WHERE organization_id = NEW.organization_id
      AND sales_order_id = NEW.sales_order_id
      AND COALESCE(device_id, '00000000-0000-0000-0000-000000000000'::uuid) IS DISTINCT FROM writer
  ) THEN
    RAISE EXCEPTION 'pagamento duplicado' USING ERRCODE = '23505';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS sale_payments_sync_zz_reject ON sale_payments;
CREATE TRIGGER sale_payments_sync_zz_reject
  BEFORE INSERT ON sale_payments
  FOR EACH ROW EXECUTE FUNCTION kommex_reject_duplicate_payment();

CREATE TABLE installation_stamp (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  product text NOT NULL DEFAULT 'kommex',
  app_version text NOT NULL DEFAULT '0',
  schema_version text NOT NULL DEFAULT '0001',
  organization_id uuid,
  device_id uuid,
  stamped_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO installation_stamp (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE TABLE backup_settings (
  organization_id uuid PRIMARY KEY REFERENCES organizations (id),
  enabled boolean NOT NULL DEFAULT true,
  every_hours integer,
  daily_at text,
  on_close boolean NOT NULL DEFAULT true,
  directory text,
  second_directory text,
  keep_count integer NOT NULL DEFAULT 14,
  cloud_upload boolean NOT NULL DEFAULT false,
  stale_days integer NOT NULL DEFAULT 2,
  low_disk_mb integer NOT NULL DEFAULT 2048,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE backup_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id),
  file_name text NOT NULL,
  file_path text NOT NULL,
  bytes bigint NOT NULL DEFAULT 0,
  status text NOT NULL,
  verified boolean NOT NULL DEFAULT false,
  detail text,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  CONSTRAINT backup_runs_status_ck CHECK (status IN ('success', 'failed'))
);

CREATE INDEX backup_runs_org_started_idx ON backup_runs (organization_id, started_at DESC);

CREATE TABLE sync_control (
  key text PRIMARY KEY,
  value text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
