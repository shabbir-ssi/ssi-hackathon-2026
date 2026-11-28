import "server-only";
import { asc, eq, sql } from "drizzle-orm";
import type { Db } from "../client";
import { steps } from "../schema";

/**
 * Step events (spec §5.4): facts with ids, stored in `steps.event`. The id is `<runId>:<seq>`, so a retried
 * step writes the same ids and the unique index turns duplicates into no-ops. A run can be rebuilt from here.
 */
export const EVENT_TYPES = [
  "upload.received",
  "dataset.profiled",
  "semantics.skipped",
  "system1.judged",
  "system1.fallback",
  "domain.classified",
  "domain.overridden",
  "domain.needs_choice",
  "domain.verified",
  "roles.read",
  "ai.finding.stated",
  "ai.finding.checked",
  "note.recorded",
  "analysis.built",
  "cube.built",
  "cube.rejected",
  "audit.planned",
  "finding.proposed",
  "finding.verified",
  "finding.rejected",
  "report.grounded",
  "question.received",
  "answer.disagreed",
  "answer.verified",
  "answer.refused",
  "guardrail.triggered",
  "run.step.started",
  "run.step.finished",
  "run.finished",
] as const;
export type EventType = (typeof EVENT_TYPES)[number];

export interface RunEvent {
  id: string;
  seq: number;
  type: EventType;
  emittedBy: string;
  causationId: string | null;
  correlationId: string;
  timestamp: string;
  version: 1;
  data: Record<string, unknown>;
}

export interface StepRow {
  agent: string;
  model?: string | null;
  tokensIn?: number;
  tokensOut?: number;
  costUsd?: number;
  ms?: number;
  output?: unknown;
  event: RunEvent;
}

export async function insertStep(database: Db, runId: string, step: StepRow): Promise<void> {
  await database
    .insert(steps)
    .values({
      runId,
      agent: step.agent,
      model: step.model ?? null,
      tokensIn: step.tokensIn ?? 0,
      tokensOut: step.tokensOut ?? 0,
      costUsd: (step.costUsd ?? 0).toFixed(6),
      ms: step.ms ?? 0,
      output: step.output ?? null,
      event: step.event,
    })
    .onConflictDoNothing();
}

/** Events of a run in order, optionally only those after `afterSeq` (for the live stream). */
export async function listSteps(database: Db, runId: string, afterSeq = -1) {
  const rows = await database
    .select()
    .from(steps)
    .where(eq(steps.runId, runId))
    .orderBy(asc(sql`(${steps.event}->>'seq')::int`));
  return rows.filter((r) => (r.event as RunEvent).seq > afterSeq);
}
