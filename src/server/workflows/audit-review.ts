import "server-only";
import { ground } from "@/engine/grounding/grounding";
import { baselineCalls, packCalls } from "@/engine/tools/candidates";
import { runTool } from "@/engine/tools/registry";
import { notApplicable, type ToolOutput } from "@/engine/tools/types";
import { assembleFindings, type Finding, type Proposal } from "@/engine/verify/findings";
import { lowerOnly, severityOf } from "@/engine/verify/severity";
import type { ToolCall } from "@/engine/verify/verifier";
import type { PackRun } from "@/packs";
import { ask } from "../agents/agent";
import type { Specialist } from "../agents/orchestrator";
import { reporter, type Report } from "../agents/reporter";
import { skeptic } from "../agents/skeptic";
import { specialist, type ToolSummary } from "../agents/specialist";
import type { AuditDeps, PlannedCalls, Prepared } from "./audit-prepare";

/** Audit steps 6–9 (spec §5.3): tools, specialists, verifier, skeptic, report with grounding. */

const FORMULA_TOOLS = new Set([
  "error_values",
  "hardcoded_constant",
  "inconsistent_formula",
  "range_omits_adjacent",
]);
const WHERE_TO_MODEL = 5;

function areaOf(call: ToolCall, packIds: ReadonlySet<string>): Specialist {
  if (packIds.has(call.id)) return "domain";
  if (FORMULA_TOOLS.has(call.tool)) return "formula";
  const probe: ToolOutput = { applicable: true, hits: [], measures: {} };
  return severityOf({ tool: call.tool, output: probe, rows: 1 }) === "observation"
    ? "statistics"
    : "integrity";
}

function safeRun(ctx: Prepared, call: ToolCall): ToolOutput {
  try {
    return runTool(ctx.dataset, call.tool, call.args);
  } catch (error) {
    return notApplicable(`could not run: ${error instanceof Error ? error.message : "error"}`);
  }
}

const summary = (call: ToolCall, out: ToolOutput): ToolSummary => ({
  callId: call.id,
  tool: call.tool,
  title: call.title,
  applicable: out.applicable,
  ...(out.reason ? { reason: out.reason } : {}),
  hits: Number(out.measures.hits ?? out.hits.length),
  where: out.hits.slice(0, WHERE_TO_MODEL).map((h) => h.where),
  measures: out.measures,
});

/** One call per distinct tool + arguments (the Generic pack repeats baseline checks); the first title wins. */
function uniqueCalls(calls: ToolCall[]): ToolCall[] {
  const seen = new Set<string>();
  return calls.filter((c) => {
    const key = `${c.tool}:${JSON.stringify(c.args)}`;
    return !seen.has(key) && Boolean(seen.add(key));
  });
}

export interface Analysis {
  calls: ToolCall[];
  outputs: Map<string, ToolOutput>;
  mandatory: Set<string>;
  findings: Finding[];
}

export async function analyse(
  deps: AuditDeps,
  ctx: Prepared,
  run: PackRun,
  planned: PlannedCalls,
): Promise<Analysis> {
  const pack = packCalls(run.checks.map((c) => ({ title: c.title, tool: c.tool, args: c.args })));
  const baseline = baselineCalls(ctx.dataset);
  const extra = planned.optional.filter((c) => planned.plan.extraCalls.includes(c.id));
  const calls = uniqueCalls([...pack, ...baseline, ...extra]);
  const outputs = new Map(calls.map((c) => [c.id, safeRun(ctx, c)]));
  // Emitted once the catalogue tools have run, so the live view can show the plan and the tools as done.
  await deps.emit("audit.planned", "orchestrator", {
    specialists: planned.plan.specialists,
    extraCalls: planned.plan.extraCalls.length,
    checks: calls.length,
    flagged: [...outputs.values()].filter((o) => Number(o.measures.hits ?? o.hits.length) > 0).length,
  });
  const packIds = new Set(pack.map((c) => c.id));
  const proposals = (
    await Promise.all(
      planned.plan.specialists.map(async (focus) => {
        const results = calls
          .filter((c) => areaOf(c, packIds) === focus)
          .map((c) => summary(c, outputs.get(c.id) ?? notApplicable("not run")));
        if (!results.some((r) => r.hits > 0 || (r.applicable && Object.keys(r.measures).length > 1)))
          return [];
        const { output } = await ask(deps.call, specialist, { focus, results });
        return output.findings.map((f): Proposal => ({ ...f, by: `${focus} specialist` }));
      }),
    )
  ).flat();
  const titleOf = (callId: string) => calls.find((c) => c.id === callId)?.title ?? null;
  for (const p of proposals)
    await deps.emit("finding.proposed", p.by, { callId: p.callId, kind: p.kind, title: titleOf(p.callId) });
  const mandatory = new Set([...baseline, ...pack].map((c) => c.id));
  const findings = await assembleFindings({
    dataset: ctx.dataset,
    calls,
    outputs,
    mandatory,
    proposals,
    rows: ctx.table.rows,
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
  return { calls, outputs, mandatory, findings };
}

export async function challenge(deps: AuditDeps, ctx: Prepared, findings: Finding[]): Promise<Finding[]> {
  const RANK = ["critical", "security", "high", "medium", "low", "observation"];
  // The most severe 25: enough for the skeptic to judge, small enough to answer within its token limit.
  const proven = findings
    .filter((f) => f.status === "proven")
    .sort((a, b) => RANK.indexOf(a.severity) - RANK.indexOf(b.severity))
    .slice(0, 25);
  if (proven.length === 0) return findings;
  const input = {
    card: ctx.card,
    findings: proven.map((f) => ({
      id: f.id,
      tool: f.tool,
      title: f.title,
      claim: f.claim,
      severity: f.severity,
      hits: f.hits,
      where: f.where.slice(0, WHERE_TO_MODEL),
    })),
  };
  const { output } = await ask(deps.call, skeptic, input);
  const verdicts = new Map(output.verdicts.map((v) => [v.id, v]));
  return findings.map((f) => {
    const v = verdicts.get(f.id);
    if (!v || f.status !== "proven" || v.verdict === "keep") return f;
    if (v.verdict === "reject")
      return { ...f, status: "rejected", reason: `skeptic: ${v.reason}`, proposedBy: f.proposedBy };
    return { ...f, severity: lowerOnly(f.severity, v.severity), reason: `skeptic lowered it: ${v.reason}` };
  });
}

export interface GroundedReport extends Report {
  ok: boolean;
  numbers: number;
  traced: number;
  untraced: string[];
}

function placeholderValues(findings: Finding[], run: PackRun) {
  const accepted = findings.filter((f) => f.status === "proven");
  const values: Record<string, number> = { "count.findings": accepted.length };
  for (const f of accepted) values[`finding.${f.id}.hits`] = f.hits;
  for (const m of run.metrics) if (typeof m.value === "number") values[`metric.${m.id}`] = m.value;
  const meaning = (key: string) => {
    const [kind, id] = key.split(".");
    return kind === "finding"
      ? `rows or items affected by ${id}`
      : kind === "metric"
        ? (run.metrics.find((m) => m.id === id)?.label ?? key)
        : "number of accepted findings";
  };
  return {
    values,
    placeholders: Object.keys(values).map((key) => ({ key, meaning: meaning(key) })),
    accepted,
  };
}

export async function writeReport(
  deps: AuditDeps,
  ctx: Prepared,
  findings: Finding[],
  run: PackRun,
): Promise<GroundedReport> {
  const { values, placeholders, accepted } = placeholderValues(findings, run);
  const labels = [
    ...ctx.dataset.tables.flatMap((t) => t.columns.map((c) => c.header)),
    ...accepted.map((f) => f.title),
  ];
  let feedback: string[] = [];
  for (let round = 0; round < 2; round += 1) {
    const input = {
      domain: run.pack,
      findings: accepted.map((f) => ({ id: f.id, severity: f.severity, claim: f.claim })),
      placeholders,
      feedback,
    };
    const { output } = await ask(deps.call, reporter, input);
    const headline = ground(output.headline, values, labels);
    const body = ground(output.summary, values, labels);
    const untraced = [...headline.untraced, ...body.untraced];
    const result = {
      ...output,
      headline: headline.text,
      summary: body.text,
      ok: untraced.length === 0,
      numbers: headline.numbers + body.numbers,
      traced: headline.traced + body.traced,
      untraced,
    };
    await deps.emit("report.grounded", "grounding", {
      ok: result.ok,
      numbers: result.numbers,
      traced: result.traced,
      round,
    });
    if (result.ok) return result;
    feedback = [`Use placeholders instead of these numbers: ${untraced.join(", ")}`];
    if (round === 1)
      return {
        ...result,
        headline: "Report withheld",
        summary:
          "The written summary contained numbers that code could not trace, so it is not shown. Every finding below is verified.",
      };
  }
  throw new Error("unreachable");
}
