-- Undoes 0007_ingredient_translations (`bun run db:revert`). The model gives the names again.
DROP TABLE IF EXISTS "ingredient_translations";
