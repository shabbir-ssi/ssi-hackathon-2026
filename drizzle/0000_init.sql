CREATE TABLE "answers" (
	"question_id" uuid PRIMARY KEY NOT NULL,
	"result" jsonb NOT NULL,
	"verified_by" text NOT NULL,
	"interpretation" jsonb NOT NULL,
	"cost_usd" numeric(12, 6) DEFAULT '0' NOT NULL
);
--> statement-breakpoint
ALTER TABLE "answers" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "budget" (
	"id" integer PRIMARY KEY NOT NULL,
	"spent" numeric(12, 6) DEFAULT '0' NOT NULL,
	"reserved" numeric(12, 6) DEFAULT '0' NOT NULL,
	"stop_at" numeric(12, 6) NOT NULL,
	CONSTRAINT "budget_single_row" CHECK ("budget"."id" = 1),
	CONSTRAINT "budget_within_stop" CHECK ("budget"."spent" >= 0 AND "budget"."reserved" >= 0 AND "budget"."spent" + "budget"."reserved" <= "budget"."stop_at")
);
--> statement-breakpoint
ALTER TABLE "budget" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "cubes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"upload_id" uuid NOT NULL,
	"table_name" text NOT NULL,
	"definition" jsonb NOT NULL,
	"cells_gz" "bytea" NOT NULL,
	"cell_count" integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE "cubes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "findings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"run_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"tool" text NOT NULL,
	"severity" text NOT NULL,
	"status" text NOT NULL,
	"reason" text,
	"evidence" jsonb NOT NULL,
	"provenance" jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "findings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "questions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"upload_id" uuid NOT NULL,
	"normalized" text NOT NULL,
	"visitor_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "questions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "quotas" (
	"visitor_hash" text NOT NULL,
	"day" date NOT NULL,
	"audits" integer DEFAULT 0 NOT NULL,
	"questions" integer DEFAULT 0 NOT NULL,
	"passcode_fails" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "quotas_visitor_hash_day_pk" PRIMARY KEY("visitor_hash","day")
);
--> statement-breakpoint
ALTER TABLE "quotas" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"upload_id" uuid NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"domain" text,
	"workflow_run_id" text,
	"report" jsonb,
	"reserved_usd" numeric(12, 6) DEFAULT '0' NOT NULL,
	"cost_usd" numeric(12, 6) DEFAULT '0' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "runs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "steps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"run_id" uuid NOT NULL,
	"agent" text NOT NULL,
	"model" text,
	"tokens_in" integer DEFAULT 0 NOT NULL,
	"tokens_out" integer DEFAULT 0 NOT NULL,
	"cost_usd" numeric(12, 6) DEFAULT '0' NOT NULL,
	"ms" integer DEFAULT 0 NOT NULL,
	"output" jsonb,
	"event" jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "steps" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "uploads" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"file_name" text NOT NULL,
	"sha256" text NOT NULL,
	"format" text NOT NULL,
	"domain" text,
	"domain_confidence" real,
	"dataset_gz" "bytea" NOT NULL,
	"data_card" jsonb,
	"sample_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone DEFAULT now() + interval '24 hours' NOT NULL
);
--> statement-breakpoint
ALTER TABLE "uploads" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "answers" ADD CONSTRAINT "answers_question_id_questions_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."questions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cubes" ADD CONSTRAINT "cubes_upload_id_uploads_id_fk" FOREIGN KEY ("upload_id") REFERENCES "public"."uploads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "findings" ADD CONSTRAINT "findings_run_id_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "questions" ADD CONSTRAINT "questions_upload_id_uploads_id_fk" FOREIGN KEY ("upload_id") REFERENCES "public"."uploads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "runs" ADD CONSTRAINT "runs_upload_id_uploads_id_fk" FOREIGN KEY ("upload_id") REFERENCES "public"."uploads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "steps" ADD CONSTRAINT "steps_run_id_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cubes_upload_id_idx" ON "cubes" USING btree ("upload_id");--> statement-breakpoint
CREATE INDEX "findings_run_id_idx" ON "findings" USING btree ("run_id");--> statement-breakpoint
CREATE UNIQUE INDEX "questions_upload_normalized_key" ON "questions" USING btree ("upload_id","normalized");--> statement-breakpoint
CREATE INDEX "runs_upload_id_idx" ON "runs" USING btree ("upload_id");--> statement-breakpoint
CREATE INDEX "steps_run_id_idx" ON "steps" USING btree ("run_id");--> statement-breakpoint
CREATE UNIQUE INDEX "steps_event_id_key" ON "steps" USING btree (("event"->>'id'));--> statement-breakpoint
CREATE UNIQUE INDEX "uploads_sha256_key" ON "uploads" USING btree ("sha256");--> statement-breakpoint
CREATE INDEX "uploads_expires_at_idx" ON "uploads" USING btree ("expires_at");--> statement-breakpoint
INSERT INTO "budget" ("id", "spent", "reserved", "stop_at") VALUES (1, 0, 0, 24) ON CONFLICT ("id") DO NOTHING;
