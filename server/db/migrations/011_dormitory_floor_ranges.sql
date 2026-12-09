ALTER TABLE dormitories ADD COLUMN available_floors int4range;

CREATE VIEW selectable_floors AS
SELECT f.id, f.dormitory_id, f.label
FROM floors f JOIN dormitories d ON d.id=f.dormitory_id
WHERE d.available_floors IS NULL OR CASE WHEN f.label ~ '^[1-9][0-9]?$'
  THEN d.available_floors @> f.label::integer ELSE false END;
