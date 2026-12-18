-- Undoes 0005_ingredient_sections (`bun run db:revert`). Sections picked by hand are lost.
DROP TABLE IF EXISTS "ingredient_sections";
