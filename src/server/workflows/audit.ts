import "server-only";
import { FatalError } from "workflow";
import { slice, type CubeCell } from "@/engine/cube/build";
import type { Dataset } from "@/engine/dataset/types";
import type { Finding } from "@/engine/verify/findings";
import { getPack, type PackId } from "@/packs";
import type { MetricResult, PackRun } from "@/packs/run";
import {
  gatewayModels,
  createCaller,
  type CallRecord,
  type CallResult,
  type ModelSource,
} from "../ai/provider";
import { settle } from "../budget/budget";
import { CAPS, RunBudget } from "../budget/run-budget";
import { db, type Db } from "../db/client";
import { insertStep, type EventType, type RunEvent } from "../db/queries/events";
import { saveCube, saveFindings } from "../db/queries/results";
import { getRun, updateRun } from "../db/queries/runs";
import { loadDataset, setUploadDetails } from "../db/queries/uploads";
import {
  classify,
  designAndBuild,
  packRunFor,
  planAudit,
  prepare,
  type AuditDeps,
  type CubeResult,
  type Prepared,
} from "./audit-prepare";
import { analyse, challenge, writeReport, type GroundedReport } from "./audit-review";
import { domainQuestion, type DomainDecision, type DomainQuestion } from "./domain";

/** The audit (spec §5.3): a pure pipeline over injected dependencies, wrapped in a durable workflow step. */
export interface AuditResult {
  domain: DomainDecision & { label: string };
  profile: { hash: string; tables: { id: string; rows: number; columns: number }[] };
  card: string;
  metrics: MetricResult[];
  notRun: PackRun["notRun"];
  cube: Omit<CubeResult, "cells" | "derived"> & {
    sample: CubeCell[];
    derived?: { definition: CubeResult["definition"]; sample: CubeCell[] };
  };
  plan: {
    specialists: string[];
    rationale: string;
    calls: { id: string; tool: string; title: string; mandatory: boolean; hits: number }[];
  };
  findings: Finding[];
  report: GroundedReport;
}

const firstSet = (cube: CubeResult) => cube.definition?.groupingSets.find((s) => s.length > 0) ?? [];

type PipelineOut = { result: AuditResult; cells: CubeCell[]; derived?: CubeResult["derived"] };

/**
 * The whole audit on whatever domain classification decided, never pausing (an unsure decision runs Generic).
 * Used offline by the sample builder and the determinism eval; live runs use `stagedAudit`, which stops to ask.
 */
export async function auditPipeline(deps: AuditDeps, raw: Dataset, override?: PackId): Promise<PipelineOut> {
  const ctx = await prepare(deps, raw);
  return finishAudit(deps, ctx, await classify(deps, ctx, override));
}

export type StagedOutcome = { kind: "paused"; question: DomainQuestion } | { kind: "done"; out: PipelineOut };

/**
 * A live audit (§9 #38): when the domain decision asks the user, it stops right after classification, before
 * the cube architect and every later (paid) stage, with what it would ask. `spent` reads the run's spend so far.
 */
export async function stagedAudit(
  deps: AuditDeps,
  raw: Dataset,
  override: PackId | undefined,
  spent: () => number,
): Promise<StagedOutcome> {
  const ctx = await prepare(deps, raw);
  const decision = await classify(deps, ctx, override);
  if (decision.askUser) return { kind: "paused", question: domainQuestion(decision, ctx.table, spent()) };
  return { kind: "done", out: await finishAudit(deps, ctx, decision) };
}

/** Steps 4–10 (spec §5.3) on a decided domain: cube, plan, specialists, verify, skeptic, report. */
async function finishAudit(deps: AuditDeps, ctx: Prepared, decision: DomainDecision): Promise<PipelineOut> {
  const run = packRunFor(ctx, decision, deps.asOf);
  const cube = await designAndBuild(deps, ctx, run);
  const planned = await planAudit(deps, ctx, cube);
  const analysis = await analyse(deps, ctx, run, planned);
  const findings = await challenge(deps, ctx, analysis.findings);
  const report = await writeReport(deps, ctx, findings, run);
  const { cells, derived, ...cubeInfo } = cube;
  const result: AuditResult = {
    domain: { ...decision, label: getPack(decision.pack).label },
    profile: {
      hash: ctx.sheet.hash,
      tables: ctx.dataset.tables.map((t) => ({ id: t.id, rows: t.rows, columns: t.columns.length })),
    },
    card: ctx.card,
    metrics: run.metrics,
    notRun: run.notRun,
    cube: {
      ...cubeInfo,
      sample: slice(cells, firstSet(cube), 12),
      ...(derived
        ? { derived: { definition: derived.definition, sample: slice(derived.cells, ["month"], 12) } }
        : {}),
    },
    plan: {
      specialists: planned.plan.specialists,
      rationale: planned.plan.rationale,
      calls: analysis.calls.map((c) => ({
        id: c.id,
        tool: c.tool,
        title: c.title,
        mandatory: analysis.mandatory.has(c.id),
        hits: Number(analysis.outputs.get(c.id)?.measures.hits ?? 0),
      })),
    },
    findings,
    report,
  };
  return { result, cells, derived };
}

/**
 * Numbers each model call within its role: 1 for a first try, 2+ for retries after an invalid reply; a valid
 * reply resets the count. Parallel calls of one role (the specialists) share a counter, so theirs is a guide.
 */
export function attemptCounter() {
  const failures = new Map<string, number>();
  return (role: string, ok: boolean): number => {
    const attempt = (failures.get(role) ?? 0) + 1;
    if (ok) failures.delete(role);
    else failures.set(role, attempt);
    return attempt;
  };
}

/** Writes step rows: one per event and one per model call, with ids `<runId>:<seq>` so retries are no-ops. */
export function recorder(database: Db, runId: string) {
  let seq = 0;
  const event = (type: EventType, emittedBy: string, data: Record<string, unknown> = {}): RunEvent => {
    seq += 1;
    return {
      id: `${runId}:${seq}`,
      seq,
      type,
      emittedBy,
      causationId: seq > 1 ? `${runId}:${seq - 1}` : null,
      correlationId: runId,
      timestamp: new Date().toISOString(),
      version: 1,
      data,
    };
  };
  const records: CallRecord[] = [];
  const attempt = attemptCounter();
  return {
    records,
    emit: async (type: EventType, by: string, data?: Record<string, unknown>) =>
      insertStep(database, runId, { agent: by, event: event(type, by, data) }),
    // A successful call arrives with its validated output (CallResult); it is kept in `steps.output` so the
    // activity feed and the Agents tab can show what the agent answered. Failed attempts carry `error`.
    onCall: async (r: CallRecord | CallResult<unknown>) => {
      records.push(r);
      const data = { ok: r.ok, error: r.error ?? null, tier: r.tier, attempt: attempt(r.role, r.ok) };
      await insertStep(database, runId, {
        agent: r.role,
        model: r.model,
        tokensIn: r.tokensIn,
        tokensOut: r.tokensOut,
        costUsd: r.costUsd,
        ms: r.ms,
        output: "output" in r ? r.output : undefined,
        event: event("run.step.finished", r.role, data),
      });
    },
  };
}

async function persist(database: Db, runId: string, uploadId: string, out: PipelineOut): Promise<void> {
  const { result } = out;
  if (result.cube.definition) await saveCube(database, uploadId, result.cube.definition, out.cells);
  if (out.derived?.definition) await saveCube(database, uploadId, out.derived.definition, out.derived.cells);
  await saveFindings(
    database,
    runId,
    result.findings.map((f) => ({
      kind: f.kind,
      tool: f.tool,
      severity: f.severity,
      status: f.status,
      reason: f.reason,
      evidence: { hits: f.hits, resultHash: f.resultHash, measures: f.measures },
      provenance: f.where,
    })),
  );
  await setUploadDetails(database, uploadId, {
    domain: result.domain.pack,
    domainConfidence: result.domain.confidence,
    dataCard: result.card,
  });
}

type Recorder = ReturnType<typeof recorder>;

/**
 * Ends a run that stopped to ask which domain it is: status `needs_domain`, the question as its report, the cost
 * so far. The events go first because the live stream closes once the run is finished and no events are left.
 */
async function pauseForDomain(database: Db, runId: string, rec: Recorder, question: DomainQuestion) {
  await rec.emit("domain.needs_choice", "workflow", { ...question });
  await rec.emit("run.finished", "workflow", { ok: true, needsDomain: true });
  await updateRun(database, runId, {
    status: "needs_domain",
    report: { needsDomain: true, ...question },
    costUsd: question.spentUsd,
    reservedUsd: 0,
  });
}

interface RunRef {
  runId: string;
  uploadId: string;
  costUsd: number;
}

async function complete(database: Db, { runId, uploadId, costUsd }: RunRef, rec: Recorder, out: PipelineOut) {
  await persist(database, runId, uploadId, out);
  await updateRun(database, runId, {
    status: "done",
    report: out.result,
    costUsd,
    reservedUsd: 0,
    domain: out.result.domain.pack,
  });
  await rec.emit("run.finished", "workflow", { ok: true });
}

/** Runs one audit end to end (or until it must ask for the domain) and settles its reservation, whatever happens. */
export async function executeAudit(
  database: Db,
  runId: string,
  models: ModelSource,
  override?: PackId,
): Promise<void> {
  const run = await getRun(database, runId);
  const reserved = Number(run.reservedUsd);
  const budget = new RunBudget(CAPS.audit);
  const rec = recorder(database, runId);
  await updateRun(database, runId, { status: "running" });
  try {
    const dataset = await loadDataset(database, run.uploadId);
    const deps: AuditDeps = {
      call: createCaller({ models, budget, onCall: rec.onCall }),
      emit: rec.emit,
      asOf: new Date().toISOString().slice(0, 10),
    };
    const outcome = await stagedAudit(deps, dataset, override, () => budget.spentUsd);
    if (outcome.kind === "paused") await pauseForDomain(database, runId, rec, outcome.question);
    else
      await complete(database, { runId, uploadId: run.uploadId, costUsd: budget.spentUsd }, rec, outcome.out);
  } catch (error) {
    const message = error instanceof Error ? error.message : "the audit failed";
    await updateRun(database, runId, {
      status: "failed",
      report: { error: message },
      costUsd: budget.spentUsd,
      reservedUsd: 0,
    });
    await rec.emit("run.finished", "workflow", { ok: false, error: message });
    throw error;
  } finally {
    await settle(database, reserved, budget.spentUsd);
  }
}

async function runAuditStep(runId: string, override?: PackId): Promise<void> {
  "use step";
  try {
    await executeAudit(db(), runId, gatewayModels(), override);
  } catch (error) {
    // Never retried: a retry would pay for the same model calls twice. The run is already marked failed.
    throw new FatalError(error instanceof Error ? error.message : "the audit failed");
  }
}

export async function auditWorkflow(runId: string, override?: PackId): Promise<void> {
  "use workflow";
  await runAuditStep(runId, override);
}
