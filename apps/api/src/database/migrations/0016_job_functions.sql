CREATE TABLE organization_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id),
  name varchar(80) NOT NULL,
  permissions text[] NOT NULL DEFAULT '{}'::text[],
  protected boolean NOT NULL DEFAULT false,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT organization_roles_name_ck CHECK (char_length(btrim(name)) >= 2)
);

CREATE UNIQUE INDEX organization_roles_org_name_uq
  ON organization_roles (organization_id, lower(name));

CREATE UNIQUE INDEX organization_roles_protected_uq
  ON organization_roles (organization_id)
  WHERE protected;

CREATE INDEX organization_roles_org_idx ON organization_roles (organization_id);

ALTER TABLE organization_memberships
  ADD COLUMN role_id uuid REFERENCES organization_roles (id);

CREATE INDEX memberships_role_idx ON organization_memberships (role_id);

INSERT INTO organization_roles (organization_id, name, permissions, protected, active)
SELECT
  id,
  'Proprietário',
  ARRAY[
    'catalog.privileged_fields',
    'customers.privileged_fields',
    'suppliers.privileged_fields',
    'pricing.write',
    'pricing.discount.override',
    'inventory.adjust',
    'inventory.locations.write',
    'inventory.transfers.close',
    'purchases.status',
    'purchases.nfe.import',
    'sales.cancel',
    'returns.close',
    'audit.read',
    'wms.picking.create',
    'wms.picking.execute',
    'wms.picking.cancel',
    'wms.shipment.create',
    'cash.session',
    'cash.movement',
    'cash.session.any',
    'fiscal.issue',
    'fiscal.cancel',
    'users.manage',
    'organization.write',
    'finance.settle',
    'inventory.count',
    'reports.read'
  ]::text[],
  true,
  true
FROM organizations;

UPDATE organization_memberships AS membership
SET role_id = role.id
FROM organization_roles AS role
WHERE role.organization_id = membership.organization_id
  AND role.protected
  AND membership.role = 'OWNER';

INSERT INTO organization_roles (organization_id, name, permissions, protected, active)
SELECT DISTINCT
  membership.organization_id,
  CASE membership.role
    WHEN 'ADMIN' THEN 'Administrador'
    WHEN 'CASHIER' THEN 'Operador de caixa'
    WHEN 'SELLER' THEN 'Vendedor'
    ELSE 'Membro'
  END,
  CASE membership.role
    WHEN 'ADMIN' THEN ARRAY[
      'catalog.privileged_fields',
      'customers.privileged_fields',
      'suppliers.privileged_fields',
      'pricing.write',
      'pricing.discount.override',
      'inventory.adjust',
      'inventory.locations.write',
      'inventory.transfers.close',
      'purchases.status',
      'purchases.nfe.import',
      'sales.cancel',
      'returns.close',
      'audit.read',
      'wms.picking.create',
      'wms.picking.execute',
      'wms.picking.cancel',
      'wms.shipment.create',
      'cash.session',
      'cash.movement',
      'cash.session.any',
      'fiscal.issue',
      'fiscal.cancel',
      'users.manage',
      'organization.write',
      'finance.settle',
      'inventory.count',
      'reports.read'
    ]::text[]
    WHEN 'CASHIER' THEN ARRAY[
      'sales.cancel',
      'cash.session',
      'cash.movement',
      'fiscal.issue',
      'fiscal.cancel',
      'returns.close',
      'reports.read'
    ]::text[]
    WHEN 'SELLER' THEN ARRAY[
      'sales.cancel',
      'fiscal.issue',
      'reports.read'
    ]::text[]
    ELSE ARRAY[]::text[]
  END,
  false,
  true
FROM organization_memberships AS membership
WHERE membership.role <> 'OWNER';

UPDATE organization_memberships AS membership
SET role_id = role.id
FROM organization_roles AS role
WHERE role.organization_id = membership.organization_id
  AND NOT role.protected
  AND membership.role <> 'OWNER'
  AND role.name = CASE membership.role
    WHEN 'ADMIN' THEN 'Administrador'
    WHEN 'CASHIER' THEN 'Operador de caixa'
    WHEN 'SELLER' THEN 'Vendedor'
    ELSE 'Membro'
  END;
