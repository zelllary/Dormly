ALTER TABLE dormitories ADD COLUMN status text NOT NULL DEFAULT 'verified' CHECK (status IN ('verified','unverified')),
  ADD COLUMN created_by uuid REFERENCES users(id), ADD COLUMN merged_into_id uuid REFERENCES dormitories(id),
  ADD UNIQUE (university_id,id);
ALTER TABLE dormitories DROP CONSTRAINT dormitories_university_id_name_key;
CREATE INDEX dormitories_active_university ON dormitories(university_id) WHERE merged_into_id IS NULL;
CREATE FUNCTION directory_key(value text) RETURNS text LANGUAGE sql IMMUTABLE STRICT AS $$
  SELECT trim(regexp_replace(regexp_replace(replace(lower(normalize(value,NFKC) COLLATE pg_catalog.pg_unicode_fast),'ё','е'),
    '[.,«»“”]+',' ','g'),'[[:space:]]+',' ','g'))
$$;
CREATE FUNCTION directory_address_key(value text) RETURNS text LANGUAGE sql IMMUTABLE STRICT AS $$
  SELECT trim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(directory_key(value) COLLATE pg_catalog.pg_unicode_fast,
    '\m(?:город|г|улица|ул|дом|д)\M',' ','g'),'\m(?:корпус|корп)\M','к','g'),
    '\mстроение\M','стр','g'),'[[:space:]]+',' ','g'))
$$;
ALTER TABLE floors ADD COLUMN status text NOT NULL DEFAULT 'verified' CHECK (status IN ('verified','unverified')),
  ADD UNIQUE (dormitory_id,id);

ALTER TABLE blocks ADD COLUMN university_id uuid REFERENCES universities(id),
  ADD COLUMN dormitory_id uuid, ADD COLUMN location_version integer NOT NULL DEFAULT 1, ALTER COLUMN floor_id DROP NOT NULL;
UPDATE blocks b SET university_id=d.university_id,dormitory_id=d.id
  FROM floors f JOIN dormitories d ON d.id=f.dormitory_id WHERE b.floor_id=f.id;
ALTER TABLE blocks ALTER COLUMN university_id SET NOT NULL,
  ADD FOREIGN KEY (university_id,dormitory_id) REFERENCES dormitories(university_id,id),
  ADD FOREIGN KEY (dormitory_id,floor_id) REFERENCES floors(dormitory_id,id),
  ADD CHECK (floor_id IS NULL OR dormitory_id IS NOT NULL);
DROP INDEX blocks_active_label;
CREATE UNIQUE INDEX blocks_active_label ON blocks(university_id,dormitory_id,floor_id,label_key)
  NULLS NOT DISTINCT WHERE archived_at IS NULL;

CREATE OR REPLACE VIEW residence_access AS
SELECT m.user_id,m.id AS epoch,b.id AS block_id,b.floor_id,b.dormitory_id,
       coalesce(b.affiliation_status='verified' AND d.status='verified' AND d.merged_into_id IS NULL AND f.status='verified',false) AS affiliated,m.joined_at
FROM block_memberships m JOIN blocks b ON b.id=m.block_id
LEFT JOIN dormitories d ON d.id=b.dormitory_id LEFT JOIN floors f ON f.id=b.floor_id
WHERE m.left_at IS NULL AND b.archived_at IS NULL;
