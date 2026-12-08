ALTER TABLE universities
  ADD COLUMN short_name text,
  ADD COLUMN source_key text UNIQUE,
  ADD CONSTRAINT university_source_has_short_name
    CHECK (source_key IS NULL OR (short_name IS NOT NULL AND btrim(short_name) <> ''));
