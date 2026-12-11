-- Undoes 0003_camp_planner (`bun run db:revert`).
DROP TABLE IF EXISTS "recipe_variations";
DROP TABLE IF EXISTS "planned_dishes";
DROP TABLE IF EXISTS "diet_groups";
ALTER TABLE "families" DROP COLUMN IF EXISTS "headcount";
