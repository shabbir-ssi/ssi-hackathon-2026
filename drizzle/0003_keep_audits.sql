ALTER TABLE "uploads" ALTER COLUMN "expires_at" SET DEFAULT now() + interval '100 years';--> statement-breakpoint
UPDATE "uploads" SET "expires_at" = now() + interval '100 years' WHERE "expires_at" < now() + interval '100 years';
