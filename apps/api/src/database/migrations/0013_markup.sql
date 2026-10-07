ALTER TABLE products
  ADD COLUMN markup_percent numeric(7, 2),
  ADD COLUMN wholesale_markup_percent numeric(7, 2),
  ADD CONSTRAINT products_markup_percent_ck CHECK (
    markup_percent IS NULL OR (markup_percent >= 0 AND markup_percent <= 9999.99)
  ),
  ADD CONSTRAINT products_wholesale_markup_percent_ck CHECK (
    wholesale_markup_percent IS NULL OR (wholesale_markup_percent >= 0 AND wholesale_markup_percent <= 9999.99)
  );

ALTER TABLE price_lists
  ADD COLUMN markup_percent numeric(7, 2),
  ADD CONSTRAINT price_lists_markup_percent_ck CHECK (
    markup_percent IS NULL OR (markup_percent >= 0 AND markup_percent <= 9999.99)
  );
