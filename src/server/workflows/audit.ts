import "server-only";
import { FatalError } from "workflow";
import type { CubeCell } from "@/engine/cube/build";
import type { CubeDefinition } from "@/engine/cube/definition";
import type { CubeSetView, DesignAttempt } from "@/engine/cube/view";
import type { Dataset } from "@/engine/dataset/types";
import type { Analysis } from "@/engine/profile/analysis";
import type { AiInsights } from "@/engine/facts/types";
import type { Coverage } from "@/engine/tools/candidates";
import type { Finding } from "@/engine/verify/findings";
import type { Note } from "@/engine/verify/notes";
import { getPack } from "@/packs";
import { confirmedRoles, readRoles, type RoleClaim, type RoleReading } from "@/packs/role-readings";
import type { MetricResult, PackRun } from "@/packs/run";
import { gatewayModels, createCaller, type ModelSource } from "../ai/provider";
import { settle } from "../budget/budget";
import { CAPS, RunBudget } from "../budget/run-budget";
import { db, type Db } from "../db/client";
import { replaceCubes, saveFindings } from "../db/queries/results";
import { getRun, updateRun } from "../db/queries/runs";
import { loadDataset, setUploadDetails } from "../db/queries/uploads";
import { askAnalyst, settleReading, type AiReading } from "./audit-ai";
import { withAnalystRoles, type PackRoleReading } from "./audit-insights";
import { recorder, type Recorder } from "./audit-recorder";
import {
  everyCheck,
  finishChecks,
  planCalls,
  verifyCode,
  type PlanCall,
  type ToolTotal,
} from "./audit-checks";
import { analyse, challenge, interpret } from "./audit-interpret";
import { cubeSetViews, designAndBuild, type CubeSetResult } from "./audit-cubes";
import { packRunFor, prepare, together, type AuditDeps, type Start } from "./audit-prepare";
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
import { dbGate } from "../system1/run-state";
import type { S1Judgement } from "../system1/types";

export { attemptCounter } from "./audit-recorder";

/**
 * The audit (spec §5.3): a pure pipeline over injected dependencies, wrapped in a durable
 * workflow step. Work that does not depend on other work starts together; code plans and runs every check.
 */
export interface AuditResult {
  domain: DomainDecision & { label: string };
  profile: { hash: string; tables: { id: string; rows: number; columns: number }[] };
  card: string;
  metrics: MetricResult[];
  notRun: PackRun["notRun"];
  /**
   * The cube step in brief: built when at least one cube of the set was built; `definition` and `sample` are the
   * set's first cube. Results stored before cube sets hold their one cube here (and HR's headcount in `derived`).
   */
  cube: {
    status: "built" | "failed";
    definition?: CubeDefinition;
    attempts: DesignAttempt[];
    reason?: string;
    sample: CubeCell[];
    derived?: { definition?: CubeDefinition; sample: CubeCell[] };
  };
  /** Every cube of the file's set, with a sample of its cells, and every dropped design with its reason. */
  cubes?: CubeSetView;
  plan: {
    /** The interpreters that ran. */
    specialists: string[];
    /** The retired Orchestrator's words on results stored by earlier builds; empty now. */
    rationale: string;
    /**
     * The calls worth a row each: flagged, not applicable, and all of the pack's. A wide file plans thousands,
     * so the rest are counted in `byTool` (results stored before that field list every call here).
     * `mandatory` is always true: no model picks a call.
     */
    calls: PlanCall[];
    /** One row per tool over every planned call. `coverage` stays the source of truth for counts. */
    byTool?: ToolTotal[];
  };
  /** Code-found findings (ids f1…) and the AI analyst's results (ids a1…), each with its mark. */
  findings: Finding[];
  report: GroundedReport;
  /** Optional so results stored by earlier builds still load and render. */
  domainVerdict?: DomainVerdict;
  roles?: RoleReading[];
  coverage?: Coverage;
  notes?: Note[];
  analysis?: Analysis;
  /** System 1's judgements (§5.5): stage 2 readings, applicability labels and claim checks. */
  system1?: S1Judgement[];
  /** The AI analyst's analysis points, insights and data trends, each with the facts code computed. */
  insights?: AiInsights;
  /** The analyst's three suggested questions: the only ones the Ask tab offers. */
  questions?: string[];
  /** The analyst's pack-role readings, each marked used when the pack ran on that column. */
  packRoles?: PackRoleReading[];
  /** Role id → column id the verdict's pack ran on; Ask runs the same pack on the same columns. */
  packMap?: Record<string, string>;
}

type PipelineOut = { result: AuditResult; cubes: { definition: CubeDefinition; cells: CubeCell[] }[] };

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

/** What the analyst added to the result: its three lists, its questions and its pack-role readings. */
function analystExtras(ai: AiReading, packed: ReturnType<typeof withAnalystRoles>) {
  return {
    insights: ai.insights,
    questions: ai.questions,
    packRoles: packed.packRoles,
    packMap: { ...packed.run.map },
  };
}

interface Assembly {
  ctx: Start["ctx"];
  first: Start["first"];
  ai: AiReading;
  run: PackRun;
  cube: CubeSetResult;
  checks: Awaited<ReturnType<typeof finishChecks>>;
  analysis: Analysis;
  findings: Finding[];
  specialists: string[];
  report: GroundedReport;
  system1: S1Judgement[];
}

function assemble(a: Assembly): Omit<AuditResult, "insights" | "questions" | "packRoles" | "packMap"> {
  return {
    domain: { ...decisionOf(a.ai.verdict, a.first), label: getPack(a.ai.verdict.pack).label },
    profile: {
      hash: a.ctx.sheet.hash,
      tables: a.ctx.dataset.tables.map((t) => ({ id: t.id, rows: t.rows, columns: t.columns.length })),
    },
    card: a.ctx.card,
    metrics: a.run.metrics,
    notRun: a.run.notRun,
    ...cubeSetViews(a.cube),
    plan: { specialists: a.specialists, rationale: "", ...planCalls(a.checks) },
    findings: a.findings,
    report: a.report,
    domainVerdict: a.ai.verdict,
    roles: a.ai.roles,
    coverage: a.checks.coverage,
    notes: a.ai.notes,
    analysis: a.analysis,
    system1: a.system1,
  };
}

/** Stages 3–6: the first pick starts the work; the AI analyst's verdict decides the domain (AC-27). */
async function finishAudit(deps: StagedDeps, { ctx, first }: Start): Promise<PipelineOut> {
  const startRun = packRunFor(ctx, first.pack, { asOf: deps.asOf });
  // Stage 3: every code check, the AI analyst and the cube design start together.
  const [checked, asked, startCube] = await together([
    everyCheck(deps, ctx),
    askAnalyst(deps, ctx, { pack: startRun.pack, reasons: first.reasons }, startRun),
    designAndBuild(deps, ctx, startRun),
  ]);
  const { reading, unavailable, facts } = asked;
  // Stage 4: code verifies the AI's roles and findings; the verdict's pack and the outcome checks run.
  const verdict = aiVerdict(first, reading.domain);
  const roles = readRoles(ctx.table, claimsOf(ctx, asked));
  const confirmed = confirmedRoles(ctx.table, roles);
  const run = await verdictRun(deps, ctx, startRun, verdict.pack);
  // The pack's checks and metrics run on the columns the analyst named for its roles (no column requirements).
  const packed = withAnalystRoles(ctx, run, reading.packRoles, deps.asOf);
  const [ai, cube, checks] = await together([
    settleReading(deps, ctx, { reading, verdict, roles, unavailable, facts }),
    // The cube set is designed again once, and only when the AI corrected the domain: on the analyst's pack roles.
    run === startRun ? Promise.resolve(startCube) : designAndBuild(deps, ctx, packed.run),
    finishChecks(ctx, checked, packed.run, confirmed),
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
  const coverage = checks.coverage;
  const written = await writeReport(deps, ctx, { findings, run: packed.run, coverage, analysis });
  const system1 = [
    ...resolveHandOffs(ctx.system1.judgements, {
      available: !unavailable,
      columns: new Set(reading.roles.map((r) => r.column)),
    }),
    ...reviewed.judgements,
    ...written.judgements,
  ];
  const parts = { ctx, first, ai, run: packed.run, cube, checks, analysis, findings, system1 };
  const result: AuditResult = {
    ...assemble({ ...parts, specialists: interpreted.specialists, report: written.report }),
    ...analystExtras(ai, packed),
  };
  return { result, cubes: cube.built.map(({ definition, cells }) => ({ definition, cells })) };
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
  // The upload's cube set is this run's: a re-audit of the same file replaces the earlier set.
  await replaceCubes(database, uploadId, out.cubes);
  await saveFindings(
    database,
    runId,
    result.findings.map((f) => ({
      kind: f.kind,
      tool: f.tool,
      // The column is not nullable; an unticked AI result carries no severity (AC-22).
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
  await rec.flush();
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
    // Every step row is in before the run reads as done, so the live view never closes on a missing event.
    await rec.flush();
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
    await rec.flush();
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
