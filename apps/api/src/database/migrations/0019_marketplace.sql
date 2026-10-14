CREATE TABLE marketplace_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  channel varchar(20) NOT NULL,
  external_seller_id varchar(80) NOT NULL,
  seller_name varchar(160),
  access_token text NOT NULL,
  refresh_token text NOT NULL,
  expires_at timestamptz NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT marketplace_accounts_org_id_uq UNIQUE (organization_id, id),
  CONSTRAINT marketplace_accounts_org_channel_uq UNIQUE (organization_id, channel),
  CONSTRAINT marketplace_accounts_channel_ck CHECK (channel IN ('MERCADO_LIVRE', 'SHOPEE'))
);

CREATE TABLE marketplace_listings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  account_id uuid NOT NULL,
  product_id uuid NOT NULL,
  external_id varchar(80) NOT NULL,
  category_id varchar(40) NOT NULL,
  image_url text NOT NULL,
  status varchar(20) NOT NULL DEFAULT 'ACTIVE',
  last_error text,
  synced_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT marketplace_listings_org_id_uq UNIQUE (organization_id, id),
  CONSTRAINT marketplace_listings_account_tenant_fk FOREIGN KEY (organization_id, account_id)
    REFERENCES marketplace_accounts (organization_id, id),
  CONSTRAINT marketplace_listings_product_tenant_fk FOREIGN KEY (organization_id, product_id)
    REFERENCES products (organization_id, id),
  CONSTRAINT marketplace_listings_org_account_product_uq UNIQUE (organization_id, account_id, product_id),
  CONSTRAINT marketplace_listings_org_account_external_uq UNIQUE (organization_id, account_id, external_id),
  CONSTRAINT marketplace_listings_status_ck CHECK (status IN ('ACTIVE', 'PAUSED')),
  CONSTRAINT marketplace_listings_image_ck CHECK (image_url ~ '^https://')
);

CREATE INDEX marketplace_listings_product_idx ON marketplace_listings (organization_id, product_id);

CREATE TABLE marketplace_stock_outbox (
  organization_id uuid NOT NULL REFERENCES organizations(id),
  product_id uuid NOT NULL,
  queued_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, product_id),
  CONSTRAINT marketplace_stock_outbox_product_tenant_fk FOREIGN KEY (organization_id, product_id)
    REFERENCES products (organization_id, id)
);
