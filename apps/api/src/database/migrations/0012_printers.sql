CREATE TABLE printers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  name varchar(80) NOT NULL,
  role varchar(20) NOT NULL,
  paper varchar(20) NOT NULL,
  copies integer NOT NULL DEFAULT 1,
  active boolean NOT NULL DEFAULT true,
  is_default boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT printers_org_id_uq UNIQUE (organization_id, id),
  CONSTRAINT printers_role_ck CHECK (role IN ('RECEIPT', 'QUOTE', 'INVOICE')),
  CONSTRAINT printers_paper_ck CHECK (paper IN ('THERMAL_58', 'THERMAL_80', 'A4')),
  CONSTRAINT printers_copies_ck CHECK (copies BETWEEN 1 AND 5),
  CONSTRAINT printers_role_paper_ck CHECK (
    (role IN ('RECEIPT', 'QUOTE') AND paper IN ('THERMAL_58', 'THERMAL_80'))
    OR (role = 'INVOICE' AND paper = 'A4')
  )
);

CREATE INDEX printers_org_role_idx ON printers (organization_id, role);
CREATE UNIQUE INDEX printers_org_default_role_uq
  ON printers (organization_id, role)
  WHERE is_default AND active;
