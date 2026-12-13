-- Templates keep a manual order (POST /api/templates/reorder). Existing ones
-- keep the order the list showed them in, by name.
ALTER TABLE template ADD COLUMN position INTEGER NOT NULL DEFAULT 0;

UPDATE template SET position = (
  SELECT COUNT(*) FROM template AS earlier
  WHERE earlier.name < template.name OR (earlier.name = template.name AND earlier.id < template.id)
);
