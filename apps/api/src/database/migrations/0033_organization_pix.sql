ALTER TABLE organizations
  ADD COLUMN pix_key varchar(77),
  ADD COLUMN pix_key_type varchar(16),
  ADD COLUMN bank_name varchar(80),
  ADD COLUMN bank_agency varchar(10),
  ADD COLUMN bank_account varchar(20),
  ADD COLUMN bank_account_digit varchar(2),
  ADD COLUMN bank_account_type varchar(16);

ALTER TABLE organizations
  ADD CONSTRAINT organizations_pix_key_type_ck
  CHECK (pix_key_type IS NULL OR pix_key_type IN ('CPF', 'CNPJ', 'EMAIL', 'PHONE', 'EVP'));

ALTER TABLE organizations
  ADD CONSTRAINT organizations_bank_account_type_ck
  CHECK (bank_account_type IS NULL OR bank_account_type IN ('CORRENTE', 'POUPANCA'));

ALTER TABLE organizations
  ADD CONSTRAINT organizations_pix_key_ck
  CHECK (pix_key IS NULL OR length(btrim(pix_key)) > 0);
