ALTER TABLE sale_payments
  ADD COLUMN authorization_code varchar(40);

ALTER TABLE sale_payments
  ADD CONSTRAINT sale_payments_authorization_ck
  CHECK (authorization_code IS NULL OR length(btrim(authorization_code)) > 0);
