ALTER TABLE fiscal_documents
  ADD COLUMN purpose varchar(20) NOT NULL DEFAULT 'SALE',
  ADD COLUMN referenced_access_key varchar(44),
  ADD COLUMN sales_return_id uuid,
  ADD COLUMN purchase_return_id uuid;

ALTER TABLE fiscal_documents
  ALTER COLUMN sales_order_id DROP NOT NULL;

ALTER TABLE fiscal_documents
  ADD CONSTRAINT fiscal_documents_purpose_ck
  CHECK (purpose IN ('SALE', 'SALE_RETURN', 'PURCHASE_RETURN'));

ALTER TABLE fiscal_documents
  ADD CONSTRAINT fiscal_documents_referenced_key_ck
  CHECK (referenced_access_key IS NULL OR referenced_access_key ~ '^[0-9]{44}$');

ALTER TABLE fiscal_documents
  ADD CONSTRAINT fiscal_documents_purpose_shape_ck
  CHECK (
    (
      purpose = 'SALE'
      AND sales_order_id IS NOT NULL
      AND sales_return_id IS NULL
      AND purchase_return_id IS NULL
      AND referenced_access_key IS NULL
    )
    OR (
      purpose = 'SALE_RETURN'
      AND sales_order_id IS NOT NULL
      AND sales_return_id IS NOT NULL
      AND purchase_return_id IS NULL
      AND referenced_access_key IS NOT NULL
    )
    OR (
      purpose = 'PURCHASE_RETURN'
      AND sales_order_id IS NULL
      AND sales_return_id IS NULL
      AND purchase_return_id IS NOT NULL
      AND referenced_access_key IS NOT NULL
    )
  );

ALTER TABLE fiscal_documents
  ADD CONSTRAINT fiscal_documents_sales_return_fk
  FOREIGN KEY (organization_id, sales_return_id)
  REFERENCES sales_returns (organization_id, id);

ALTER TABLE fiscal_documents
  ADD CONSTRAINT fiscal_documents_purchase_return_fk
  FOREIGN KEY (organization_id, purchase_return_id)
  REFERENCES purchase_returns (organization_id, id);

CREATE UNIQUE INDEX fiscal_documents_open_sales_return_uq
  ON fiscal_documents (organization_id, sales_return_id)
  WHERE sales_return_id IS NOT NULL AND status NOT IN ('CANCELED', 'REJECTED');

CREATE UNIQUE INDEX fiscal_documents_open_purchase_return_uq
  ON fiscal_documents (organization_id, purchase_return_id)
  WHERE purchase_return_id IS NOT NULL AND status NOT IN ('CANCELED', 'REJECTED');
