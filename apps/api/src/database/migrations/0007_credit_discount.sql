ALTER TABLE products
  ADD COLUMN max_discount_percent numeric(5, 2);

ALTER TABLE products
  ADD CONSTRAINT products_max_discount_percent_ck
  CHECK (
    max_discount_percent IS NULL
    OR (max_discount_percent >= 0 AND max_discount_percent <= 100)
  );

ALTER TABLE price_lists
  ADD COLUMN max_discount_percent numeric(5, 2);

ALTER TABLE price_lists
  ADD CONSTRAINT price_lists_max_discount_percent_ck
  CHECK (
    max_discount_percent IS NULL
    OR (max_discount_percent >= 0 AND max_discount_percent <= 100)
  );

CREATE INDEX sales_orders_org_customer_status_idx
  ON sales_orders (organization_id, customer_id, status)
  WHERE customer_id IS NOT NULL;
