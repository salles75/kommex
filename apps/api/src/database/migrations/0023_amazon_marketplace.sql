ALTER TABLE marketplace_accounts DROP CONSTRAINT marketplace_accounts_channel_ck;
ALTER TABLE marketplace_accounts
  ADD CONSTRAINT marketplace_accounts_channel_ck
  CHECK (channel IN ('MERCADO_LIVRE', 'SHOPEE', 'AMAZON'));

ALTER TABLE marketplace_apps DROP CONSTRAINT marketplace_apps_channel_ck;
ALTER TABLE marketplace_apps
  ADD CONSTRAINT marketplace_apps_channel_ck
  CHECK (channel IN ('MERCADO_LIVRE', 'SHOPEE', 'AMAZON'));

ALTER TABLE marketplace_listings ALTER COLUMN title TYPE varchar(200);
ALTER TABLE marketplace_listings ALTER COLUMN category_id TYPE varchar(80);

CREATE TABLE marketplace_order_imports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  channel varchar(20) NOT NULL,
  external_order_id varchar(80) NOT NULL,
  sales_order_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT marketplace_order_imports_org_id_uq UNIQUE (organization_id, id),
  CONSTRAINT marketplace_order_imports_external_uq UNIQUE (organization_id, channel, external_order_id),
  CONSTRAINT marketplace_order_imports_channel_ck CHECK (channel IN ('MERCADO_LIVRE', 'SHOPEE', 'AMAZON')),
  CONSTRAINT marketplace_order_imports_order_fk FOREIGN KEY (organization_id, sales_order_id)
    REFERENCES sales_orders (organization_id, id)
);

CREATE TABLE notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  title varchar(160) NOT NULL,
  body varchar(500) NOT NULL,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT notifications_org_id_uq UNIQUE (organization_id, id)
);

CREATE INDEX notifications_org_created_idx ON notifications (organization_id, created_at DESC);
