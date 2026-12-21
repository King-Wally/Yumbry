-- Undoes 0006_prep_reminders (`bun run db:revert`); the reminders are lost.
ALTER TABLE "planned_dishes" DROP COLUMN "prep_days_before";--> statement-breakpoint
ALTER TABLE "planned_dishes" DROP COLUMN "prep_note";
