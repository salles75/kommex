ALTER TABLE fiscal_certificates
  ADD COLUMN kind varchar(2) NOT NULL DEFAULT 'A1',
  ADD COLUMN key_mode varchar(16) NOT NULL DEFAULT 'FILE';

ALTER TABLE fiscal_certificates
  ADD CONSTRAINT fiscal_certificates_kind_ck
  CHECK (kind IN ('A1', 'A2', 'A3', 'A4'));

ALTER TABLE fiscal_certificates
  ADD CONSTRAINT fiscal_certificates_key_mode_ck
  CHECK (key_mode IN ('FILE', 'HARDWARE'));
