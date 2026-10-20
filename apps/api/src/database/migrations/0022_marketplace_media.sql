CREATE TABLE marketplace_media (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  byte_size integer NOT NULL,
  bytes bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT marketplace_media_org_id_uq UNIQUE (organization_id, id),
  CONSTRAINT marketplace_media_size_ck CHECK (byte_size BETWEEN 32 AND 2000000 AND byte_size = octet_length(bytes))
);

ALTER TABLE marketplace_listings DROP CONSTRAINT marketplace_listings_image_ck;

ALTER TABLE marketplace_listings ADD CONSTRAINT marketplace_listings_image_ck
  CHECK (
    image_url ~ '^https://'
    OR image_url ~ '^media:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
  );
