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
} from "./audit-prepare";
import { analyse, challenge, writeReport, type GroundedReport } from "./audit-review";
import type { DomainDecision } from "./domain";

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

export async function auditPipeline(
  deps: AuditDeps,
  raw: Dataset,
  override?: PackId,
): Promise<{ result: AuditResult; cells: CubeCell[]; derived?: CubeResult["derived"] }> {
  const ctx = await prepare(deps, raw);
  const decision = await classify(deps, ctx, override);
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

async function persist(
  database: Db,
  runId: string,
  uploadId: string,
  out: Awaited<ReturnType<typeof auditPipeline>>,
): Promise<void> {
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

/** Runs one audit end to end and settles its reservation, whatever happens. */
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
    const out = await auditPipeline(deps, dataset, override);
    await persist(database, runId, run.uploadId, out);
    await updateRun(database, runId, {
      status: "done",
      report: out.result,
      costUsd: budget.spentUsd,
      reservedUsd: 0,
      domain: out.result.domain.pack,
    });
    await rec.emit("run.finished", "workflow", { ok: true });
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
