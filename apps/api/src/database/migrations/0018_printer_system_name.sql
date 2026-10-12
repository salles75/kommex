ALTER TABLE printers
  ADD COLUMN system_name varchar(120);

ALTER TABLE printers
  ADD CONSTRAINT printers_system_name_ck
  CHECK (system_name IS NULL OR length(btrim(system_name)) > 0);
