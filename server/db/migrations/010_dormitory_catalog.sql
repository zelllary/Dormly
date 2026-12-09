ALTER TABLE dormitories
  ADD COLUMN address text,
  ADD COLUMN source_key text UNIQUE,
  ADD CONSTRAINT dormitory_source_has_address
    CHECK (source_key IS NULL OR (address IS NOT NULL AND btrim(address) <> ''));
