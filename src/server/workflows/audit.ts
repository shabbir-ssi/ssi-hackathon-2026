import "server-only";
import { FatalError } from "workflow";
import { slice, type CubeCell } from "@/engine/cube/build";
import type { Dataset } from "@/engine/dataset/types";
import type { Analysis } from "@/engine/profile/analysis";
import type { Coverage } from "@/engine/tools/candidates";
import type { Finding } from "@/engine/verify/findings";
import type { Note } from "@/engine/verify/notes";
import { getPack } from "@/packs";
import { confirmedRoles, readRoles, type RoleClaim, type RoleReading } from "@/packs/role-readings";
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
import { askAnalyst, settleReading } from "./audit-ai";
import {
  everyCheck,
  finishChecks,
  planCalls,
  verifyCode,
  type PlanCall,
  type ToolTotal,
} from "./audit-checks";
import { analyse, challenge, interpret } from "./audit-interpret";
import {
  designAndBuild,
  packRunFor,
  prepare,
  together,
  type AuditDeps,
  type CubeResult,
  type Start,
} from "./audit-prepare";
import { writeReport, type GroundedReport } from "./audit-review";
import { labelApplicability, withLabels } from "./audit-claims";
import {
  resolveHandOffs,
  rereadPackRoles,
  roleClaims,
  securityItems,
  withSystem1,
  type StagedDeps,
} from "./audit-system1";
import { aiVerdict, decisionOf, type DomainDecision, type DomainVerdict } from "./domain";
import { createSystem1 } from "../system1/judge";
import type { S1StepRow } from "../system1/records";
import { dbGate } from "../system1/run-state";
import type { S1Judgement } from "../system1/types";

/**
 * The audit (spec §5.3, staged by §10.8): a pure pipeline over injected dependencies, wrapped in a durable
 * workflow step. Work that does not depend on other work starts together; code plans and runs every check.
 */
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
    /** The interpreters that ran. */
    specialists: string[];
    /** The retired Orchestrator's words on results stored before Amendment A1; empty since. */
    rationale: string;
    /**
     * The calls worth a row each: flagged, not applicable, and all of the pack's. A wide file plans thousands,
     * so the rest are counted in `byTool` (results stored before that field list every call here).
     * `mandatory` is always true since Amendment A1: no model picks a call.
     */
    calls: PlanCall[];
    /** One row per tool over every planned call. `coverage` stays the source of truth for counts. */
    byTool?: ToolTotal[];
  };
  /** Code-found findings (ids f1…) and the AI analyst's results (ids a1…), each with its mark. */
  findings: Finding[];
  report: GroundedReport;
  /** Amendment A1 (§10.8). Optional so results stored before it still load and render. */
  domainVerdict?: DomainVerdict;
  roles?: RoleReading[];
  coverage?: Coverage;
  notes?: Note[];
  analysis?: Analysis;
  /** System 1's judgements (§5.5): stage 2 readings, applicability labels and claim checks. */
  system1?: S1Judgement[];
}

const firstSet = (cube: CubeResult) => cube.definition?.groupingSets.find((s) => s.length > 0) ?? [];

function cubeView(cube: CubeResult): AuditResult["cube"] {
  const { cells, derived, ...info } = cube;
  return {
    ...info,
    sample: slice(cells, firstSet(cube), 12),
    ...(derived
      ? { derived: { definition: derived.definition, sample: slice(derived.cells, ["month"], 12) } }
      : {}),
  };
}

type PipelineOut = { result: AuditResult; cells: CubeCell[]; derived?: CubeResult["derived"] };

/**
 * The whole audit (spec §5.3): it never pauses and never asks for the domain. Live runs, the sample builder and
 * the evals all use it. Stages 1–2: profile, then the first pick.
 */
export async function auditPipeline(deps: AuditDeps, raw: Dataset): Promise<PipelineOut> {
  const staged = withSystem1(deps);
  return finishAudit(staged, await prepare(staged, raw));
}

/** The pack that runs: the start pack, or the verdict's with its pack roles read again once (stage 4). */
async function verdictRun(deps: StagedDeps, ctx: Start["ctx"], start: PackRun, pack: PackRun["pack"]) {
  if (pack === start.pack) return start;
  const roles = await rereadPackRoles(deps, ctx, pack);
  return packRunFor(ctx, pack, { asOf: deps.asOf, roles });
}

/** Stage 5's System 1 labels, then the Skeptic, which receives them (AC-39). */
async function labelThenChallenge(
  deps: StagedDeps,
  ctx: Start["ctx"],
  found: { coded: Finding[]; checks: Parameters<typeof labelApplicability>[2]["checks"] },
) {
  const { labels, judgements } = await labelApplicability(deps, ctx, found);
  const judge = await challenge(deps, ctx, { ...found, labels });
  return { labels, judgements, judge };
}

/** The roles code fit-tests: the analyst's first (its corrections win), then System 1's (AC-29: none without the analyst). */
function claimsOf(ctx: Start["ctx"], asked: { reading: { roles: RoleClaim[] }; unavailable: boolean }) {
  return asked.unavailable ? [] : [...asked.reading.roles, ...roleClaims(ctx.system1.judgements)];
}

/** Stages 3–6: the first pick starts the work; the AI analyst's verdict decides the domain (AC-27). */
async function finishAudit(deps: StagedDeps, { ctx, first }: Start): Promise<PipelineOut> {
  const startRun = packRunFor(ctx, first.pack, { asOf: deps.asOf });
  // Stage 3: every code check, the AI analyst and the cube design start together.
  const [checked, asked, startCube] = await together([
    everyCheck(deps, ctx),
    askAnalyst(deps, ctx, { pack: startRun.pack, reasons: first.reasons }),
    designAndBuild(deps, ctx, startRun),
  ]);
  const { reading, unavailable } = asked;
  // Stage 4: code verifies the AI's roles and findings; the verdict's pack and the outcome checks run.
  const verdict = aiVerdict(first, reading.domain);
  const roles = readRoles(ctx.table, claimsOf(ctx, asked));
  const confirmed = confirmedRoles(ctx.table, roles);
  const run = await verdictRun(deps, ctx, startRun, verdict.pack);
  const [ai, cube, checks] = await together([
    settleReading(deps, ctx, { reading, verdict, roles, unavailable }),
    // The cube is designed again once, and only when the AI corrected the domain.
    run === startRun ? Promise.resolve(startCube) : designAndBuild(deps, ctx, run),
    finishChecks(ctx, checked, run, confirmed),
  ]);
  const coded = await verifyCode(deps, ctx, checks);
  // Stage 5: interpreters, the Skeptic and the analysis block together.
  const all = [...coded, ...ai.findings, ...securityItems(ctx.system1.judgements, ctx.table)];
  const [interpreted, reviewed, analysis] = await together([
    interpret(deps, ctx, all, checks.packIds),
    labelThenChallenge(deps, ctx, { coded, checks }),
    analyse(deps, ctx, confirmed),
  ]);
  const findings = withLabels(reviewed.judge(interpreted.apply(all)), reviewed.labels);
  // Stage 6: the report, its claim check (System 1) and the grounding check.
  const written = await writeReport(deps, ctx, { findings, run, coverage: checks.coverage, analysis });
  const report = written.report;
  const result: AuditResult = {
    domain: { ...decisionOf(ai.verdict, first, ctx.table), label: getPack(ai.verdict.pack).label },
    profile: {
      hash: ctx.sheet.hash,
      tables: ctx.dataset.tables.map((t) => ({ id: t.id, rows: t.rows, columns: t.columns.length })),
    },
    card: ctx.card,
    metrics: run.metrics,
    notRun: run.notRun,
    cube: cubeView(cube),
    plan: { specialists: interpreted.specialists, rationale: "", ...planCalls(checks) },
    findings,
    report,
    domainVerdict: ai.verdict,
    roles: ai.roles,
    coverage: checks.coverage,
    notes: ai.notes,
    analysis,
    system1: [
      ...resolveHandOffs(ctx.system1.judgements, {
        available: !unavailable,
        columns: new Set(reading.roles.map((r) => r.column)),
      }),
      ...reviewed.judgements,
      ...written.judgements,
    ],
  };
  return { result, cells: cube.cells, derived: cube.derived };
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
    // System 1's rows (spec §5.10.6): `system1.judged` and `system1.fallback`, with Jev's model, tokens and cost.
    s1Sink: async (row: S1StepRow) =>
      insertStep(database, runId, {
        agent: row.agent,
        model: row.model,
        tokensIn: row.tokensIn,
        costUsd: row.costUsd,
        ms: row.ms,
        output: row.output ?? undefined,
        event: event(row.type, row.agent, row.data),
      }),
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

/** What `findings.evidence` keeps: the proof, and the A1 fields that have no column of their own. */
function evidenceOf(f: Finding) {
  return {
    hits: f.hits,
    resultHash: f.resultHash,
    measures: f.measures,
    origin: f.origin,
    mark: f.mark,
    checkedBy: f.checkedBy,
    meaning: f.meaning,
    fix: f.fix,
    relatedTo: f.relatedTo,
    applicability: f.applicability,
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
      // The column is not nullable; an unticked AI result carries no severity (AC-41).
      severity: f.severity ?? "none",
      status: f.status,
      reason: f.reason,
      evidence: evidenceOf(f),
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

/** Runs one audit end to end and settles its reservation, whatever happens. */
export async function executeAudit(database: Db, runId: string, models: ModelSource): Promise<void> {
  const run = await getRun(database, runId);
  const reserved = Number(run.reservedUsd);
  const budget = new RunBudget(CAPS.audit);
  const rec = recorder(database, runId);
  await updateRun(database, runId, { status: "running" });
  try {
    const dataset = await loadDataset(database, run.uploadId);
    const call = createCaller({ models, budget, onCall: rec.onCall });
    const deps: AuditDeps = {
      call,
      emit: rec.emit,
      asOf: new Date().toISOString().slice(0, 10),
      s1: createSystem1({ call, budget, gate: dbGate(database), sink: rec.s1Sink }),
    };
    const out = await auditPipeline(deps, dataset);
    await complete(database, { runId, uploadId: run.uploadId, costUsd: budget.spentUsd }, rec, out);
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

async function runAuditStep(runId: string): Promise<void> {
  "use step";
  try {
    await executeAudit(db(), runId, gatewayModels());
  } catch (error) {
    // Never retried: a retry would pay for the same model calls twice. The run is already marked failed.
    throw new FatalError(error instanceof Error ? error.message : "the audit failed");
  }
}

export async function auditWorkflow(runId: string): Promise<void> {
  "use workflow";
  await runAuditStep(runId);
}
