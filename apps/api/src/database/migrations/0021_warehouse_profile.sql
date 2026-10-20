ALTER TABLE warehouses
  ADD COLUMN code varchar(40),
  ADD COLUMN description varchar(500),
  ADD COLUMN zip_code varchar(8),
  ADD COLUMN street varchar(160),
  ADD COLUMN number varchar(20),
  ADD COLUMN complement varchar(80),
  ADD COLUMN district varchar(80),
  ADD COLUMN city varchar(80),
  ADD COLUMN state varchar(2),
  ADD COLUMN contact_name varchar(120),
  ADD COLUMN phone varchar(20),
  ADD COLUMN notes text;

ALTER TABLE warehouses
  ADD CONSTRAINT warehouses_code_ck CHECK (code IS NULL OR length(btrim(code)) > 0),
  ADD CONSTRAINT warehouses_description_ck CHECK (description IS NULL OR length(btrim(description)) > 0),
  ADD CONSTRAINT warehouses_zip_code_ck CHECK (zip_code IS NULL OR zip_code ~ '^[0-9]{8}$'),
  ADD CONSTRAINT warehouses_state_ck CHECK (state IS NULL OR state ~ '^[A-Z]{2}$'),
  ADD CONSTRAINT warehouses_notes_ck CHECK (notes IS NULL OR length(btrim(notes)) > 0);
