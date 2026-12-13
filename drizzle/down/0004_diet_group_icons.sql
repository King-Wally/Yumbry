-- Undoes 0004_diet_group_icons (`bun run db:revert`); the dropped notes are not restored.
ALTER TABLE "recipe_variations" ADD COLUMN "note" text;--> statement-breakpoint
ALTER TABLE "diet_groups" DROP COLUMN "icon";
