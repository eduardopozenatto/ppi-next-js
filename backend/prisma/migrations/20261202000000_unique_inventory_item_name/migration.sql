-- Existing collisions must be resolved by renaming items before applying this migration.
CREATE UNIQUE INDEX "inventory_items_normalized_name_key"
ON "inventory_items" (lower(regexp_replace("name", '^[[:space:]]+|[[:space:]]+$', '', 'g')));
