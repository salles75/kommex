CREATE TABLE marketplace_apps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  channel varchar(20) NOT NULL,
  client_id varchar(200) NOT NULL,
  client_secret text NOT NULL,
  redirect_uri varchar(300) NOT NULL,
  api_host varchar(200),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT marketplace_apps_org_id_uq UNIQUE (organization_id, id),
  CONSTRAINT marketplace_apps_org_channel_uq UNIQUE (organization_id, channel),
  CONSTRAINT marketplace_apps_channel_ck CHECK (channel IN ('MERCADO_LIVRE', 'SHOPEE')),
  CONSTRAINT marketplace_apps_redirect_ck CHECK (redirect_uri ~ '^https?://[^ ]+/marketplace/callback$'),
  CONSTRAINT marketplace_apps_secret_ck CHECK (length(client_secret) > 0)
);

ALTER TABLE marketplace_listings
  ADD COLUMN image_urls jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN title varchar(120) NOT NULL DEFAULT '',
  ADD COLUMN description text NOT NULL DEFAULT '',
  ADD COLUMN price numeric(19,4) NOT NULL DEFAULT 0,
  ADD COLUMN condition varchar(10) NOT NULL DEFAULT 'NEW',
  ADD COLUMN listing_type varchar(40),
  ADD COLUMN brand varchar(120),
  ADD COLUMN gtin varchar(20),
  ADD COLUMN seller_sku varchar(80),
  ADD COLUMN weight_kg numeric(19,4),
  ADD COLUMN package_length numeric(19,4),
  ADD COLUMN package_width numeric(19,4),
  ADD COLUMN package_height numeric(19,4),
  ADD COLUMN warranty_type varchar(20),
  ADD COLUMN warranty_days integer,
  ADD COLUMN logistic_id integer,
  ADD COLUMN attributes jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE marketplace_listings
  ALTER COLUMN title DROP DEFAULT,
  ALTER COLUMN description DROP DEFAULT,
  ALTER COLUMN price DROP DEFAULT,
  ALTER COLUMN condition DROP DEFAULT;

ALTER TABLE marketplace_listings
  ADD CONSTRAINT marketplace_listings_condition_ck CHECK (condition IN ('NEW', 'USED')),
  ADD CONSTRAINT marketplace_listings_price_ck CHECK (price >= 0),
  ADD CONSTRAINT marketplace_listings_listing_type_ck CHECK (
    listing_type IS NULL OR listing_type IN ('gold_special', 'gold_pro', 'free')
  ),
  ADD CONSTRAINT marketplace_listings_warranty_ck CHECK (
    warranty_type IS NULL OR warranty_type IN ('NONE', 'SELLER', 'FACTORY')
  );
