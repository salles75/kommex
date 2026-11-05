ALTER TABLE printers
  ADD COLUMN network_host varchar(80),
  ADD COLUMN network_port integer NOT NULL DEFAULT 9100;

ALTER TABLE printers
  ADD CONSTRAINT printers_network_host_ck
  CHECK (network_host IS NULL OR length(btrim(network_host)) > 0);

ALTER TABLE printers
  ADD CONSTRAINT printers_network_port_ck
  CHECK (network_port BETWEEN 1 AND 65535);
