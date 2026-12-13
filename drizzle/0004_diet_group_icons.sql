ALTER TABLE "diet_groups" ADD COLUMN "icon" text DEFAULT 'leaf' NOT NULL;--> statement-breakpoint
ALTER TABLE "recipe_variations" DROP COLUMN "note";