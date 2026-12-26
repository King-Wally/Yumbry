CREATE TABLE "ingredient_translations" (
	"family_id" integer NOT NULL,
	"name" text NOT NULL,
	"swedish" text NOT NULL,
	CONSTRAINT "ingredient_translations_family_id_name_pk" PRIMARY KEY("family_id","name")
);
--> statement-breakpoint
ALTER TABLE "ingredient_translations" ADD CONSTRAINT "ingredient_translations_family_id_families_id_fk" FOREIGN KEY ("family_id") REFERENCES "public"."families"("id") ON DELETE cascade ON UPDATE no action;