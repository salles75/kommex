ALTER TABLE fiscal_documents
  ADD COLUMN purchase_order_id uuid;

ALTER TABLE fiscal_documents
  DROP CONSTRAINT fiscal_documents_purpose_ck;

ALTER TABLE fiscal_documents
  ADD CONSTRAINT fiscal_documents_purpose_ck
  CHECK (purpose IN ('SALE', 'SALE_RETURN', 'PURCHASE_RETURN', 'PURCHASE_ENTRY'));

ALTER TABLE fiscal_documents
  DROP CONSTRAINT fiscal_documents_purpose_shape_ck;

ALTER TABLE fiscal_documents
  ADD CONSTRAINT fiscal_documents_purpose_shape_ck
  CHECK (
    (
      purpose = 'SALE'
      AND sales_order_id IS NOT NULL
      AND sales_return_id IS NULL
      AND purchase_return_id IS NULL
      AND purchase_order_id IS NULL
      AND referenced_access_key IS NULL
    )
    OR (
      purpose = 'SALE_RETURN'
      AND sales_order_id IS NOT NULL
      AND sales_return_id IS NOT NULL
      AND purchase_return_id IS NULL
      AND purchase_order_id IS NULL
      AND referenced_access_key IS NOT NULL
    )
    OR (
      purpose = 'PURCHASE_RETURN'
      AND sales_order_id IS NULL
      AND sales_return_id IS NULL
      AND purchase_return_id IS NOT NULL
      AND purchase_order_id IS NULL
      AND referenced_access_key IS NOT NULL
    )
    OR (
      purpose = 'PURCHASE_ENTRY'
      AND sales_order_id IS NULL
      AND sales_return_id IS NULL
      AND purchase_return_id IS NULL
      AND purchase_order_id IS NOT NULL
    )
  );

ALTER TABLE fiscal_documents
  ADD CONSTRAINT fiscal_documents_purchase_order_fk
  FOREIGN KEY (organization_id, purchase_order_id)
  REFERENCES purchase_orders (organization_id, id);

CREATE UNIQUE INDEX fiscal_documents_open_purchase_entry_uq
  ON fiscal_documents (organization_id, purchase_order_id)
  WHERE purpose = 'PURCHASE_ENTRY' AND status NOT IN ('CANCELED', 'REJECTED');
