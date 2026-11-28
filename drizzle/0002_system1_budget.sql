ALTER TABLE "budget" ADD COLUMN "s1_spent" numeric(12, 6) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "budget" ADD COLUMN "s1_stop_at" numeric(12, 6) DEFAULT '2' NOT NULL;--> statement-breakpoint
ALTER TABLE "budget" ADD CONSTRAINT "budget_s1_non_negative" CHECK ("budget"."s1_spent" >= 0 AND "budget"."s1_stop_at" >= 0);