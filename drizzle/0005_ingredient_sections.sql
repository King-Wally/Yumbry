CREATE TABLE "ingredient_sections" (
	"family_id" integer NOT NULL,
	"name" text NOT NULL,
	"section" text NOT NULL,
	CONSTRAINT "ingredient_sections_family_id_name_pk" PRIMARY KEY("family_id","name")
);
--> statement-breakpoint
ALTER TABLE "ingredient_sections" ADD CONSTRAINT "ingredient_sections_family_id_families_id_fk" FOREIGN KEY ("family_id") REFERENCES "public"."families"("id") ON DELETE cascade ON UPDATE no action;