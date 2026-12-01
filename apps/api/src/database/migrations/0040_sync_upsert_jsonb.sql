-- json_populate_record só aceita json. O payload da fila é jsonb.
CREATE OR REPLACE FUNCTION kommex_upsert_row(target_table text, payload jsonb, op text)
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  assignments text;
BEGIN
  IF op = 'DELETE' THEN
    EXECUTE format('DELETE FROM %I WHERE id = $1', target_table) USING (payload->>'id')::uuid;
    RETURN;
  END IF;
  SELECT string_agg(format('%I = excluded.%I', column_name, column_name), ', ' ORDER BY ordinal_position)
    INTO assignments
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = target_table
    AND column_name <> 'id'
    AND is_generated = 'NEVER';
  EXECUTE format(
    'INSERT INTO %I SELECT (jsonb_populate_record(NULL::%I, $1)).* ON CONFLICT (id) DO UPDATE SET %s',
    target_table,
    target_table,
    assignments
  ) USING payload;
END;
$$;
