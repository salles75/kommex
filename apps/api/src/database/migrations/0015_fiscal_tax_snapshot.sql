ALTER TABLE fiscal_documents
  ADD COLUMN tax_base_total numeric(19, 2),
  ADD COLUMN icms_total numeric(19, 2),
  ADD COLUMN pis_total numeric(19, 2),
  ADD COLUMN cofins_total numeric(19, 2);

ALTER TABLE fiscal_document_items
  ADD COLUMN line_total numeric(19, 2),
  ADD COLUMN tax_base numeric(19, 2),
  ADD COLUMN icms_cst varchar(3),
  ADD COLUMN icms_csosn varchar(4),
  ADD COLUMN icms_rate numeric(7, 4),
  ADD COLUMN icms_amount numeric(19, 2),
  ADD COLUMN pis_cst varchar(2),
  ADD COLUMN pis_rate numeric(7, 4),
  ADD COLUMN pis_amount numeric(19, 2),
  ADD COLUMN cofins_cst varchar(2),
  ADD COLUMN cofins_rate numeric(7, 4),
  ADD COLUMN cofins_amount numeric(19, 2);
