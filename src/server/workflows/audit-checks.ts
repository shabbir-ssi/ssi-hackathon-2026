import "server-only";
import type { Dataset } from "@/engine/dataset/types";
import {
  auditCalls,
  coverageOf,
  outcomeCalls,
  packCalls,
  type CheckPlan,
  type Coverage,
  type NotRun,
} from "@/engine/tools/candidates";
import { runTool } from "@/engine/tools/registry";
import { notApplicable, type ToolOutput } from "@/engine/tools/types";
import { ANALYSIS_ONLY, codeFindings, hitCount, type Finding } from "@/engine/verify/findings";
import type { ToolCall } from "@/engine/verify/verifier";
import type { PackRun } from "@/packs";
import type { ConfirmedRoles } from "@/packs/role-readings";
import type { AuditDeps, Prepared } from "./audit-prepare";

/**
 * The code checks of an audit (spec §5.3, §5.9.8). Code plans every call and runs every call: no model picks
 * one. The every-file checks start in stage 3 beside the AI analyst and the cube design; the pack's checks
 * and the outcome checks join in stage 4, once the domain and the roles are known. Every planned call ends
 * passed, flagged or not run with a reason (AC-38).
 */
const SLICE_MS = 12;

/** One result per distinct tool + arguments, so a pack check that repeats an every-file check runs once. */
export type Results = Map<string, ToolOutput>;

const keyOf = (call: ToolCall) => `${call.tool}:${JSON.stringify(call.args)}`;

function safeRun(dataset: Dataset, call: ToolCall): ToolOutput {
  try {
    return runTool(dataset, call.tool, call.args);
  } catch (error) {
    return notApplicable(`could not run: ${error instanceof Error ? error.message : "error"}`);
  }
}

/** A macrotask yield: lets model replies and progress events through between batches of checks. */
const pause = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** Runs the calls not yet in `done`, in batches of a few milliseconds with a yield between batches. */
export async function runChecks(dataset: Dataset, calls: readonly ToolCall[], done: Results): Promise<void> {
  let since = Date.now();
  for (const call of calls) {
    const key = keyOf(call);
    if (done.has(key)) continue;
    done.set(key, safeRun(dataset, call));
    if (Date.now() - since < SLICE_MS) continue;
    await pause();
    since = Date.now();
  }
}

export interface Checked {
  plan: CheckPlan;
  done: Results;
}

/** Stage 3: every check that needs neither a domain nor a role, on every eligible column and pair. */
export async function everyCheck(deps: AuditDeps, ctx: Prepared): Promise<Checked> {
  const plan = auditCalls(ctx.dataset, { asOf: deps.asOf });
  await deps.emit("run.step.started", "tools", { step: "code checks", checks: plan.calls.length });
  const done: Results = new Map();
  await runChecks(ctx.dataset, plan.calls, done);
  const flagged = plan.calls.filter((c) => counts(c, done.get(keyOf(c)))).length;
  await deps.emit("audit.planned", "tools", {
    specialists: ["domain", "integrity", "statistics"],
    extraCalls: 0,
    checks: plan.calls.length,
    flagged,
    notRun: plan.notRun.length,
  });
  return { plan, done };
}

/** A call whose hits are a finding (`spearman_bh` feeds the analysis block instead). */
const counts = (call: ToolCall, out?: ToolOutput) => !ANALYSIS_ONLY.includes(call.tool) && hitCount(out) > 0;

function uniqueCalls(calls: readonly ToolCall[]): ToolCall[] {
  const seen = new Set<string>();
  return calls.filter((c) => !seen.has(keyOf(c)) && Boolean(seen.add(keyOf(c))));
}

export interface CheckRun {
  calls: ToolCall[];
  outputs: Map<string, ToolOutput>;
  packIds: Set<string>;
  coverage: Coverage;
}

/** For coverage, a call that only feeds the analysis block counts as passed, not flagged. */
function forCoverage(call: ToolCall, out: ToolOutput): ToolOutput {
  if (!ANALYSIS_ONLY.includes(call.tool) || !out.applicable) return out;
  return { ...out, hits: [], measures: { ...out.measures, hits: 0 } };
}

/** Stage 4: adds the verdict pack's checks and the outcome checks, and closes the coverage count. */
export async function finishChecks(
  ctx: Prepared,
  base: Checked,
  run: PackRun,
  roles: ConfirmedRoles,
): Promise<CheckRun> {
  const pack = packCalls(run.checks.map((c) => ({ title: c.title, tool: c.tool, args: c.args })));
  // The pack already ran its checks: keep those results instead of running them again.
  pack.forEach((call, i) => {
    const output = run.checks[i]?.output;
    if (output && !base.done.has(keyOf(call))) base.done.set(keyOf(call), output);
  });
  const outcome = outcomeCalls(ctx.dataset, roles);
  const calls = uniqueCalls([...pack, ...base.plan.calls, ...outcome.calls]);
  await runChecks(ctx.dataset, calls, base.done);
  const outputs = new Map(
    calls.map((c) => [c.id, base.done.get(keyOf(c)) ?? notApplicable("the check did not run")]),
  );
  const notRun: NotRun[] = [
    ...base.plan.notRun,
    ...outcome.notRun,
    ...run.notRun.map((n) => ({
      title: n.title,
      reason: n.reason ?? `needs a column for: ${n.missing.join(", ")}`,
    })),
  ];
  const judged = new Map(calls.map((c) => [c.id, forCoverage(c, outputs.get(c.id) ?? notApplicable(""))]));
  return {
    calls,
    outputs,
    packIds: new Set(pack.map((c) => c.id)),
    coverage: coverageOf(calls, judged, notRun),
  };
}

/** Turns every flagged call into a finding with a code-written claim, re-run by the verifier. */
export async function verifyCode(deps: AuditDeps, ctx: Prepared, checks: CheckRun): Promise<Finding[]> {
  const findings = await codeFindings({
    dataset: ctx.dataset,
    calls: checks.calls,
    outputs: checks.outputs,
    rows: ctx.table.rows,
    screens: checks.packIds,
  });
  for (const f of findings) {
    await deps.emit(f.status === "proven" ? "finding.verified" : "finding.rejected", "verifier", {
      id: f.id,
      tool: f.tool,
      title: f.title,
      hits: f.hits,
      reason: f.reason ?? null,
    });
  }
  return findings;
}

export interface PlanCall {
  id: string;
  tool: string;
  title: string;
  mandatory: boolean;
  hits: number;
}

/** Every planned call of one tool, counted. */
export interface ToolTotal {
  tool: string;
  planned: number;
  flagged: number;
  notRun: number;
}

/**
 * The plan as the result stores it. A wide file plans thousands of calls, so only the ones worth a row are
 * kept one by one (flagged, not applicable, and every pack call); `byTool` counts all of them, in the order
 * each tool first ran.
 */
export function planCalls(checks: CheckRun): { calls: PlanCall[]; byTool: ToolTotal[] } {
  const totals = new Map<string, ToolTotal>();
  const calls: PlanCall[] = [];
  for (const c of checks.calls) {
    const out = checks.outputs.get(c.id);
    const flagged = counts(c, out);
    const notRun = !out?.applicable;
    const total = totals.get(c.tool) ?? { tool: c.tool, planned: 0, flagged: 0, notRun: 0 };
    total.planned += 1;
    total.flagged += Number(flagged);
    total.notRun += Number(notRun);
    totals.set(c.tool, total);
    if (flagged || notRun || checks.packIds.has(c.id))
      calls.push({
        id: c.id,
        tool: c.tool,
        title: c.title,
        mandatory: true,
        hits: flagged ? hitCount(out) : 0,
      });
  }
  return { calls, byTool: [...totals.values()] };
}
