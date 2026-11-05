ALTER TABLE branches
  ALTER COLUMN nfce_series SET DEFAULT '100';

UPDATE branches
SET nfce_series = CASE WHEN nfe_series = '100' THEN '101' ELSE '100' END
WHERE nfce_series = nfe_series;

ALTER TABLE branches
  ADD CONSTRAINT branches_fiscal_series_ck
  CHECK (nfce_series <> nfe_series);

ALTER TABLE branches
  ADD COLUMN nfce_max_amount numeric(14, 2) NOT NULL DEFAULT 10000;

ALTER TABLE branches
  ADD COLUMN nfce_contingency_max_amount numeric(14, 2) NOT NULL DEFAULT 200000;

ALTER TABLE branches
  ADD CONSTRAINT branches_nfce_limits_ck
  CHECK (
    nfce_max_amount > 0
    AND nfce_contingency_max_amount >= nfce_max_amount
  );
