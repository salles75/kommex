ALTER TABLE organizations
  ADD COLUMN ibs_cbs_emission boolean NOT NULL DEFAULT false;

ALTER TABLE products
  ADD COLUMN ibs_cbs_cst varchar(3),
  ADD COLUMN c_class_trib varchar(6);

ALTER TABLE products
  ADD CONSTRAINT products_ibs_cbs_cst_ck
  CHECK (ibs_cbs_cst IS NULL OR ibs_cbs_cst ~ '^[0-9]{3}$');

ALTER TABLE products
  ADD CONSTRAINT products_c_class_trib_ck
  CHECK (c_class_trib IS NULL OR c_class_trib ~ '^[0-9]{6}$');

ALTER TABLE products
  ADD CONSTRAINT products_c_class_trib_cst_ck
  CHECK (
    ibs_cbs_cst IS NULL
    OR c_class_trib IS NULL
    OR left(c_class_trib, 3) = ibs_cbs_cst
  );

ALTER TABLE fiscal_documents
  ADD COLUMN ibs_cbs_base_total numeric(19, 2),
  ADD COLUMN ibs_uf_total numeric(19, 2),
  ADD COLUMN ibs_mun_total numeric(19, 2),
  ADD COLUMN cbs_total numeric(19, 2);

ALTER TABLE fiscal_document_items
  ADD COLUMN ibs_cbs_cst varchar(3),
  ADD COLUMN c_class_trib varchar(6),
  ADD COLUMN ibs_cbs_base numeric(19, 2),
  ADD COLUMN ibs_uf_rate numeric(7, 4),
  ADD COLUMN ibs_uf_amount numeric(19, 2),
  ADD COLUMN ibs_mun_rate numeric(7, 4),
  ADD COLUMN ibs_mun_amount numeric(19, 2),
  ADD COLUMN cbs_rate numeric(7, 4),
  ADD COLUMN cbs_amount numeric(19, 2);

ALTER TABLE fiscal_document_items
  ADD CONSTRAINT fiscal_document_items_ibs_cbs_cst_ck
  CHECK (ibs_cbs_cst IS NULL OR ibs_cbs_cst ~ '^[0-9]{3}$');

ALTER TABLE fiscal_document_items
  ADD CONSTRAINT fiscal_document_items_c_class_trib_ck
  CHECK (c_class_trib IS NULL OR c_class_trib ~ '^[0-9]{6}$');
