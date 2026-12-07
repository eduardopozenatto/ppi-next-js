BEGIN;

-- Databases previously synchronized through db push may already have this index.
CREATE UNIQUE INDEX IF NOT EXISTS "users_matricula_key" ON "users"("matricula");

-- IF NOT EXISTS matches by name. Check that the index enforces the intended rule.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_index AS idx
    JOIN pg_attribute AS col
      ON col.attrelid = idx.indrelid AND col.attname = 'matricula'
    WHERE idx.indrelid = '"users"'::regclass
      AND idx.indexrelid = '"users_matricula_key"'::regclass
      AND idx.indisunique AND idx.indisvalid AND idx.indisready AND idx.indimmediate
      AND NOT idx.indnullsnotdistinct
      AND idx.indnkeyatts = 1 AND idx.indkey[0] = col.attnum
      AND idx.indpred IS NULL AND idx.indexprs IS NULL
  ) THEN
    RAISE EXCEPTION 'users_matricula_key must enforce uniqueness of non-null users.matricula values';
  END IF;
END $$;

COMMIT;
