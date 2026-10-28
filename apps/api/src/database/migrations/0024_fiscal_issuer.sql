ALTER TABLE organizations
  ADD COLUMN city_code varchar(7);

ALTER TABLE organizations
  ADD CONSTRAINT organizations_city_code_ck
  CHECK (city_code IS NULL OR city_code ~ '^[0-9]{7}$');

ALTER TABLE branches
  ADD COLUMN city_code varchar(7);

ALTER TABLE branches
  ADD CONSTRAINT branches_city_code_ck
  CHECK (city_code IS NULL OR city_code ~ '^[0-9]{7}$');

ALTER TABLE customers
  ADD COLUMN city_code varchar(7);

ALTER TABLE customers
  ADD CONSTRAINT customers_city_code_ck
  CHECK (city_code IS NULL OR city_code ~ '^[0-9]{7}$');

CREATE TABLE fiscal_certificates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id),
  branch_id uuid NOT NULL,
  pfx_sealed text NOT NULL,
  password_sealed text NOT NULL,
  subject text NOT NULL,
  not_after timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fiscal_certificates_org_id_uq UNIQUE (organization_id, id),
  CONSTRAINT fiscal_certificates_branch_uq UNIQUE (organization_id, branch_id),
  CONSTRAINT fiscal_certificates_branch_fk
    FOREIGN KEY (organization_id, branch_id) REFERENCES branches (organization_id, id)
);

ALTER TABLE fiscal_documents
  ADD COLUMN signed_xml text,
  ADD COLUMN cancel_protocol varchar(60);
