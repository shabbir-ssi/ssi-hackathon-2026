import { sql } from "drizzle-orm";
import {
  check,
  customType,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

/** Binary column for compressed payloads (Drizzle has no built-in bytea). */
const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });

/** Money as numeric; read back as a string by the driver, converted by the queries that need numbers. */
const usd = (name: string) => numeric(name, { precision: 12, scale: 6 }).notNull().default("0");
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const uploadRef = () =>
  uuid("upload_id")
    .notNull()
    .references(() => uploads.id, { onDelete: "cascade" });
const runRef = () =>
  uuid("run_id")
    .notNull()
    .references(() => runs.id, { onDelete: "cascade" });

// Every table enables Row Level Security with no policies: only the server's own connection can read it.

export const uploads = pgTable(
  "uploads",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    fileName: text("file_name").notNull(),
    sha256: text("sha256").notNull(),
    format: text("format").notNull(),
    domain: text("domain"),
    domainConfidence: real("domain_confidence"),
    datasetGz: bytea("dataset_gz").notNull(),
    dataCard: jsonb("data_card"),
    sampleId: text("sample_id"),
    createdAt: createdAt(),
    expiresAt: timestamp("expires_at", { withTimezone: true })
      .notNull()
      .default(sql`now() + interval '100 years'`),
  },
  (t) => [uniqueIndex("uploads_sha256_key").on(t.sha256), index("uploads_expires_at_idx").on(t.expiresAt)],
).enableRLS();

export const cubes = pgTable(
  "cubes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    uploadId: uploadRef(),
    tableName: text("table_name").notNull(),
    definition: jsonb("definition").notNull(),
    cellsGz: bytea("cells_gz").notNull(),
    cellCount: integer("cell_count").notNull(),
  },
  (t) => [index("cubes_upload_id_idx").on(t.uploadId)],
).enableRLS();

export const runs = pgTable(
  "runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    uploadId: uploadRef(),
    status: text("status").notNull().default("queued"),
    domain: text("domain"),
    workflowRunId: text("workflow_run_id"),
    report: jsonb("report"),
    reservedUsd: usd("reserved_usd"),
    costUsd: usd("cost_usd"),
    createdAt: createdAt(),
  },
  (t) => [index("runs_upload_id_idx").on(t.uploadId)],
).enableRLS();

export const steps = pgTable(
  "steps",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    runId: runRef(),
    agent: text("agent").notNull(),
    model: text("model"),
    tokensIn: integer("tokens_in").notNull().default(0),
    tokensOut: integer("tokens_out").notNull().default(0),
    costUsd: usd("cost_usd"),
    ms: integer("ms").notNull().default(0),
    output: jsonb("output"),
    event: jsonb("event").notNull(),
  },
  (t) => [
    index("steps_run_id_idx").on(t.runId),
    uniqueIndex("steps_event_id_key").on(sql`(${t.event}->>'id')`),
  ],
).enableRLS();

export const findings = pgTable(
  "findings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    runId: runRef(),
    kind: text("kind").notNull(),
    tool: text("tool").notNull(),
    severity: text("severity").notNull(),
    status: text("status").notNull(),
    reason: text("reason"),
    evidence: jsonb("evidence").notNull(),
    provenance: jsonb("provenance").notNull(),
  },
  (t) => [index("findings_run_id_idx").on(t.runId)],
).enableRLS();

// `questions` and `answers` are unused since Ask was removed; they stay until a migration drops them.
export const questions = pgTable(
  "questions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    uploadId: uploadRef(),
    normalized: text("normalized").notNull(),
    visitorHash: text("visitor_hash").notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("questions_upload_normalized_key").on(t.uploadId, t.normalized)],
).enableRLS();

export const answers = pgTable("answers", {
  questionId: uuid("question_id")
    .primaryKey()
    .references(() => questions.id, { onDelete: "cascade" }),
  result: jsonb("result").notNull(),
  verifiedBy: text("verified_by").notNull(),
  interpretation: jsonb("interpretation").notNull(),
  costUsd: usd("cost_usd"),
}).enableRLS();

export const budget = pgTable(
  "budget",
  {
    id: integer("id").primaryKey(),
    spent: usd("spent"),
    reserved: usd("reserved"),
    stopAt: numeric("stop_at", { precision: 12, scale: 6 }).notNull(),
    /** System 1 (Jev) spend, also counted in `spent` through each run's settlement (spec §5.4). */
    s1Spent: usd("s1_spent"),
    /** System 1's own stop: at or past it, typed questions go to the typed judge (spec §5.10.6). */
    s1StopAt: numeric("s1_stop_at", { precision: 12, scale: 6 }).notNull().default("2"),
  },
  // One row only; spend and reservations never go negative or past the stop.
  (t) => [
    check("budget_single_row", sql`${t.id} = 1`),
    check(
      "budget_within_stop",
      sql`${t.spent} >= 0 AND ${t.reserved} >= 0 AND ${t.spent} + ${t.reserved} <= ${t.stopAt}`,
    ),
    check("budget_s1_non_negative", sql`${t.s1Spent} >= 0 AND ${t.s1StopAt} >= 0`),
  ],
).enableRLS();

export const quotas = pgTable(
  "quotas",
  {
    visitorHash: text("visitor_hash").notNull(),
    day: date("day").notNull(),
    audits: integer("audits").notNull().default(0),
    /** Unused since Ask was removed; kept until a migration drops it. */
    questions: integer("questions").notNull().default(0),
    passcodeFails: integer("passcode_fails").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.visitorHash, t.day] })],
).enableRLS();
