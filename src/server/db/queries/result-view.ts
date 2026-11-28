import "server-only";
import type { ResultData, StepRow } from "@/components/result/types";
import { getPack, type PackId } from "@/packs";
import type { AuditResult } from "../../workflows/audit";
import type { DomainQuestion } from "../../workflows/domain";
import { budgetState } from "../../budget/budget";
import { loadEvalSuites } from "../../cache/evals";
import type { Db } from "../client";
import { redact, streamEvent, type StepRecordLike } from "../../stream/step-event";
import { listSteps, type RunEvent } from "./events";
import { listCubes } from "./results";
import { getRun } from "./runs";

/** Builds the result screen's data for a run from the database (steps, cubes, budget, evals). */
export function stepRows(rows: (StepRecordLike & { agent: string })[]): StepRow[] {
  return rows.map((r) => {
    const event = streamEvent(r);
    const { data } = event;
    return {
      agent: r.agent,
      model: r.model,
      tier: (data.tier as StepRow["tier"]) ?? null,
      tokensIn: r.tokensIn,
      tokensOut: r.tokensOut,
      costUsd: Number(r.costUsd),
      ms: r.ms,
      type: event.type,
      ok: data.ok !== false,
      ...(typeof data.attempt === "number" ? { attempt: data.attempt } : {}),
      ...(typeof data.error === "string" && data.error ? { error: data.error } : {}),
      ...(event.output ? { output: event.output } : {}),
    };
  });
}

export async function loadRunResult(database: Db, runId: string): Promise<ResultData> {
  const run = await getRun(database, runId);
  const [steps, cubes, budget, evals] = await Promise.all([
    listSteps(database, runId),
    listCubes(database, run.uploadId),
    budgetState(database),
    loadEvalSuites(),
  ]);
  const audit = run.status === "done" ? (run.report as AuditResult) : null;
  const last = steps.at(-1)?.event as RunEvent | undefined;
  return {
    source: { kind: "run", runId, uploadId: run.uploadId },
    status: run.status as ResultData["status"],
    audit,
    ...(run.status === "failed"
      ? { error: redact((run.report as { error?: string } | null)?.error ?? "the audit failed") }
      : {}),
    ...(run.status === "needs_domain" ? { domainQuestion: run.report as DomainQuestion } : {}),
    steps: stepRows(steps),
    costUsd: Number(run.costUsd),
    startedAt: run.createdAt.toISOString(),
    elapsedMs: last ? Math.max(0, Date.parse(last.timestamp) - run.createdAt.getTime()) : 0,
    cubes: cubes.map((c) => ({ id: c.id, table: c.definition.table })),
    packQuestions: audit ? getPack(audit.domain.pack as PackId).questions : [],
    budget: { spent: budget.spent, stopAt: budget.stopAt },
    evals: evals.map((e) => ({ suite: e.suite, passed: e.passed, summary: e.summary })),
  };
}
