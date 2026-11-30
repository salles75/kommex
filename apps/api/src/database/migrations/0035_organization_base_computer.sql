ALTER TABLE organizations
  ADD COLUMN base_computer_id varchar(36),
  ADD COLUMN base_computer_name varchar(40),
  ADD COLUMN base_computer_at timestamptz;

ALTER TABLE organizations
  ADD CONSTRAINT organizations_base_computer_ck
  CHECK (
    (base_computer_id IS NULL AND base_computer_name IS NULL AND base_computer_at IS NULL)
    OR (
      base_computer_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      AND base_computer_name IS NOT NULL
      AND length(btrim(base_computer_name)) BETWEEN 2 AND 40
      AND base_computer_at IS NOT NULL
    )
  );
