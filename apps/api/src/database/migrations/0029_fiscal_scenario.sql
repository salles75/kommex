ALTER TABLE products
  ADD COLUMN icms_destination_rate numeric(7, 4);

ALTER TABLE products
  ADD CONSTRAINT products_icms_destination_rate_ck
  CHECK (
    icms_destination_rate IS NULL
    OR (icms_destination_rate >= 0 AND icms_destination_rate <= 100)
  );

CREATE TABLE fiscal_corrections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id),
  fiscal_document_id uuid NOT NULL,
  sequence integer NOT NULL,
  text text NOT NULL,
  protocol varchar(60),
  idempotency_key varchar(120) NOT NULL,
  created_by uuid NOT NULL REFERENCES users (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fiscal_corrections_sequence_ck CHECK (sequence BETWEEN 1 AND 20),
  CONSTRAINT fiscal_corrections_text_ck CHECK (char_length(btrim(text)) BETWEEN 15 AND 1000)
);

CREATE UNIQUE INDEX fiscal_corrections_org_id_uq
  ON fiscal_corrections (organization_id, id);

CREATE UNIQUE INDEX fiscal_corrections_org_key_uq
  ON fiscal_corrections (organization_id, idempotency_key);

CREATE UNIQUE INDEX fiscal_corrections_document_sequence_uq
  ON fiscal_corrections (organization_id, fiscal_document_id, sequence);

ALTER TABLE fiscal_corrections
  ADD CONSTRAINT fiscal_corrections_document_fk
  FOREIGN KEY (organization_id, fiscal_document_id)
  REFERENCES fiscal_documents (organization_id, id);
