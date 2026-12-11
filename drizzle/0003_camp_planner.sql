CREATE TABLE "diet_groups" (
	"id" serial PRIMARY KEY NOT NULL,
	"family_id" integer NOT NULL,
	"name" text NOT NULL,
	"count" integer NOT NULL,
	"sort_order" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "planned_dishes" (
	"id" serial PRIMARY KEY NOT NULL,
	"family_id" integer NOT NULL,
	"date" date NOT NULL,
	"slot" text NOT NULL,
	"recipe_id" integer NOT NULL,
	"sort_order" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "recipe_variations" (
	"id" serial PRIMARY KEY NOT NULL,
	"recipe_id" integer NOT NULL,
	"diet_group_id" integer NOT NULL,
	"note" text,
	"changes" jsonb NOT NULL,
	CONSTRAINT "recipe_variations_recipe_id_diet_group_id_unique" UNIQUE("recipe_id","diet_group_id")
);
--> statement-breakpoint
ALTER TABLE "families" ADD COLUMN "headcount" integer;--> statement-breakpoint
ALTER TABLE "diet_groups" ADD CONSTRAINT "diet_groups_family_id_families_id_fk" FOREIGN KEY ("family_id") REFERENCES "public"."families"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "planned_dishes" ADD CONSTRAINT "planned_dishes_family_id_families_id_fk" FOREIGN KEY ("family_id") REFERENCES "public"."families"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "planned_dishes" ADD CONSTRAINT "planned_dishes_recipe_id_recipes_id_fk" FOREIGN KEY ("recipe_id") REFERENCES "public"."recipes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipe_variations" ADD CONSTRAINT "recipe_variations_recipe_id_recipes_id_fk" FOREIGN KEY ("recipe_id") REFERENCES "public"."recipes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipe_variations" ADD CONSTRAINT "recipe_variations_diet_group_id_diet_groups_id_fk" FOREIGN KEY ("diet_group_id") REFERENCES "public"."diet_groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "diet_groups_family_id_index" ON "diet_groups" USING btree ("family_id");--> statement-breakpoint
CREATE INDEX "planned_dishes_family_id_date_index" ON "planned_dishes" USING btree ("family_id","date");--> statement-breakpoint
CREATE INDEX "planned_dishes_recipe_id_index" ON "planned_dishes" USING btree ("recipe_id");--> statement-breakpoint
CREATE INDEX "recipe_variations_diet_group_id_index" ON "recipe_variations" USING btree ("diet_group_id");