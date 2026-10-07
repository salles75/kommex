CREATE OR REPLACE FUNCTION kommex_is_valid_cpf_cnpj(value text)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
STRICT
AS $$
DECLARE
  digits text := regexp_replace(value, '[^0-9]', '', 'g');
  total integer;
  expected integer;
  index integer;
  weights integer[];
BEGIN
  IF digits ~ '^([0-9])\1+$' THEN RETURN false; END IF;
  IF length(digits) = 11 THEN
    total := 0;
    FOR index IN 1..9 LOOP total := total + substring(digits, index, 1)::integer * (11 - index); END LOOP;
    expected := (total * 10) % 11;
    IF expected = 10 THEN expected := 0; END IF;
    IF expected <> substring(digits, 10, 1)::integer THEN RETURN false; END IF;
    total := 0;
    FOR index IN 1..10 LOOP total := total + substring(digits, index, 1)::integer * (12 - index); END LOOP;
    expected := (total * 10) % 11;
    IF expected = 10 THEN expected := 0; END IF;
    RETURN expected = substring(digits, 11, 1)::integer;
  ELSIF length(digits) = 14 THEN
    weights := ARRAY[5,4,3,2,9,8,7,6,5,4,3,2];
    total := 0;
    FOR index IN 1..12 LOOP total := total + substring(digits, index, 1)::integer * weights[index]; END LOOP;
    expected := CASE WHEN total % 11 < 2 THEN 0 ELSE 11 - total % 11 END;
    IF expected <> substring(digits, 13, 1)::integer THEN RETURN false; END IF;
    weights := ARRAY[6,5,4,3,2,9,8,7,6,5,4,3,2];
    total := 0;
    FOR index IN 1..13 LOOP total := total + substring(digits, index, 1)::integer * weights[index]; END LOOP;
    expected := CASE WHEN total % 11 < 2 THEN 0 ELSE 11 - total % 11 END;
    RETURN expected = substring(digits, 14, 1)::integer;
  END IF;
  RETURN false;
END $$;

DO $$
DECLARE
  invalid_count integer;
  collision_count integer;
BEGIN
  SELECT count(*) INTO invalid_count
  FROM (
    SELECT document FROM organizations WHERE document IS NOT NULL AND (length(regexp_replace(document, '[^0-9]', '', 'g')) <> 14 OR NOT kommex_is_valid_cpf_cnpj(document))
    UNION ALL
    SELECT document FROM branches WHERE document IS NOT NULL AND (length(regexp_replace(document, '[^0-9]', '', 'g')) <> 14 OR NOT kommex_is_valid_cpf_cnpj(document))
    UNION ALL
    SELECT document FROM customers WHERE document IS NOT NULL AND NOT kommex_is_valid_cpf_cnpj(document)
    UNION ALL
    SELECT document FROM suppliers WHERE document IS NOT NULL AND NOT kommex_is_valid_cpf_cnpj(document)
  ) invalid_documents;
  IF invalid_count > 0 THEN
    RAISE EXCEPTION 'Document normalization aborted: % records have an invalid CPF/CNPJ length', invalid_count;
  END IF;

  SELECT count(*) INTO collision_count
  FROM (
    SELECT organization_id, regexp_replace(document, '[^0-9]', '', 'g') normalized
    FROM customers WHERE document IS NOT NULL AND regexp_replace(document, '[^0-9]', '', 'g') <> ''
    GROUP BY organization_id, normalized HAVING count(*) > 1
    UNION ALL
    SELECT organization_id, regexp_replace(document, '[^0-9]', '', 'g') normalized
    FROM suppliers WHERE document IS NOT NULL AND regexp_replace(document, '[^0-9]', '', 'g') <> ''
    GROUP BY organization_id, normalized HAVING count(*) > 1
  ) collisions;
  IF collision_count > 0 THEN
    RAISE EXCEPTION 'Document normalization aborted: % normalized document collisions require manual resolution', collision_count;
  END IF;
END $$;

UPDATE organizations SET document = NULLIF(regexp_replace(document, '[^0-9]', '', 'g'), '') WHERE document IS NOT NULL;
UPDATE branches SET document = NULLIF(regexp_replace(document, '[^0-9]', '', 'g'), '') WHERE document IS NOT NULL;
UPDATE customers SET document = NULLIF(regexp_replace(document, '[^0-9]', '', 'g'), '') WHERE document IS NOT NULL;
UPDATE suppliers SET document = NULLIF(regexp_replace(document, '[^0-9]', '', 'g'), '') WHERE document IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS organizations_document_uq
  ON organizations (document) WHERE document IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS customers_org_document_uq
  ON customers (organization_id, document) WHERE document IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS suppliers_org_document_uq
  ON suppliers (organization_id, document) WHERE document IS NOT NULL;

ALTER TABLE organizations ADD CONSTRAINT organizations_document_valid_ck
  CHECK (document IS NULL OR (document ~ '^[0-9]{14}$' AND kommex_is_valid_cpf_cnpj(document)));
ALTER TABLE branches ADD CONSTRAINT branches_document_valid_ck
  CHECK (document IS NULL OR (document ~ '^[0-9]{14}$' AND kommex_is_valid_cpf_cnpj(document)));
ALTER TABLE customers ADD CONSTRAINT customers_document_valid_ck
  CHECK (document IS NULL OR (document ~ '^([0-9]{11}|[0-9]{14})$' AND kommex_is_valid_cpf_cnpj(document)));
ALTER TABLE suppliers ADD CONSTRAINT suppliers_document_valid_ck
  CHECK (document IS NULL OR (document ~ '^([0-9]{11}|[0-9]{14})$' AND kommex_is_valid_cpf_cnpj(document)));
