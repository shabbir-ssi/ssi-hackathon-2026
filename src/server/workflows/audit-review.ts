import "server-only";
import { ground } from "@/engine/grounding/grounding";
import type { Analysis } from "@/engine/profile/analysis";
import type { Coverage } from "@/engine/tools/candidates";
import { severityTotals, type Finding } from "@/engine/verify/findings";
import type { PackRun } from "@/packs";
import { ask } from "../agents/agent";
import { reporter, type Report } from "../agents/reporter";
import { columnLabels } from "./audit-ai";
import type { AuditDeps, Prepared } from "./audit-prepare";

/**
 * Stage 6 (spec §10.8): the Reporter writes with placeholders, code fills them, and the grounding check
 * traces every number left in the prose. A report that still holds an untraced number after one rewrite is
 * withheld.
 */
const ANALYSIS_WORDS = 120;

export interface GroundedReport {
  headline: string;
  summary: string;
  questions: string[];
  /** What code checked and found in order. Absent on results stored before Amendment A1. */
  cleanBill?: string;
  /** What the analysis block shows, in at most 120 words. Absent on older results. */
  analysis?: string;
  ok: boolean;
  numbers: number;
  traced: number;
  untraced: string[];
  /** True when both drafts failed and the summary is code's fixed sentences with the counts (AC-31). */
  byCode?: boolean;
}

export interface ReportInput {
  findings: Finding[];
  run: PackRun;
  coverage: Coverage;
  analysis: Analysis;
}

interface Placeholder {
  key: string;
  value: number;
  meaning: string;
}

const unticked = (f: Finding) => f.origin === "ai" && f.mark !== "verified";

function countPlaceholders(findings: Finding[], coverage: Coverage): Placeholder[] {
  const accepted = findings.filter((f) => f.status === "proven");
  const totals = severityTotals(findings);
  const checks = coverage.passed + coverage.flagged + coverage.notRun.length;
  return [
    { key: "count.findings", value: accepted.length, meaning: "number of verified findings" },
    {
      key: "count.unticked",
      value: findings.filter(unticked).length,
      meaning: "AI results code could not confirm",
    },
    ...Object.entries(totals).map(([severity, value]) => ({
      key: `count.${severity}`,
      value,
      meaning: `verified findings of severity ${severity}`,
    })),
    { key: "coverage.checks", value: checks, meaning: "checks code planned" },
    { key: "coverage.passed", value: coverage.passed, meaning: "checks that ran and found nothing" },
    { key: "coverage.flagged", value: coverage.flagged, meaning: "checks that flagged something" },
    { key: "coverage.not_run", value: coverage.notRun.length, meaning: "checks that could not run" },
    ...accepted.map((f) => ({
      key: `finding.${f.id}.hits`,
      value: f.hits,
      meaning: `rows or items affected by ${f.id}`,
    })),
  ];
}

function analysisPlaceholders(analysis: Analysis): Placeholder[] {
  const [strongest] = analysis.relationships;
  const { overview, outcome } = analysis;
  return [
    { key: "analysis.rows", value: overview.rows, meaning: "rows in the file" },
    { key: "analysis.columns", value: overview.columns, meaning: "columns in the file" },
    { key: "analysis.empty_cells", value: overview.emptyCells, meaning: "empty cells in the file" },
    ...(outcome
      ? [
          {
            key: "analysis.outcome_pct",
            value: Math.round(outcome.positiveShare * 1000) / 10,
            meaning: `percent of rows where ${outcome.column} is the positive value`,
          },
          {
            key: "analysis.breakdowns",
            value: outcome.breakdowns.length,
            meaning: "category columns the outcome rate is broken down by",
          },
        ]
      : []),
    ...(strongest
      ? [
          {
            key: "analysis.strongest_rho",
            value: Math.round(strongest.rho * 100) / 100,
            meaning: `rank correlation of the most related pair, ${strongest.a} and ${strongest.b}`,
          },
        ]
      : []),
  ];
}

function placeholdersOf({ findings, run, coverage, analysis }: ReportInput): Placeholder[] {
  const metrics = run.metrics.flatMap((m) =>
    typeof m.value === "number" ? [{ key: `metric.${m.id}`, value: m.value, meaning: m.label }] : [],
  );
  return [...countPlaceholders(findings, coverage), ...metrics, ...analysisPlaceholders(analysis)];
}

const words = (text: string) => text.split(/\s+/).filter(Boolean).length;

function groundDraft(output: Report, values: Record<string, number>, labels: string[]): GroundedReport {
  const parts = [output.headline, output.summary, output.cleanBill, output.analysis].map((text) =>
    ground(text, values, labels),
  );
  const [headline, summary, cleanBill, analysis] = parts.map((p) => p.text);
  const untraced = [
    ...parts.flatMap((p) => p.untraced),
    ...(words(output.analysis) > ANALYSIS_WORDS ? [`analysis over ${ANALYSIS_WORDS} words`] : []),
  ];
  return {
    questions: output.questions,
    headline: headline ?? "",
    summary: summary ?? "",
    cleanBill: cleanBill ?? "",
    analysis: analysis ?? "",
    ok: untraced.length === 0,
    numbers: parts.reduce((n, p) => n + p.numbers, 0),
    traced: parts.reduce((n, p) => n + p.traced, 0),
    untraced,
  };
}

const SEVERITY_ORDER = ["critical", "security", "high", "medium", "low", "observation"] as const;

/** The summary code writes from fixed sentences and the counts when both drafts failed (AC-31). */
export function codeSummary(input: Pick<ReportInput, "findings" | "coverage">): string {
  const totals = severityTotals(input.findings);
  const bySeverity = SEVERITY_ORDER.filter((s) => (totals[s] ?? 0) > 0).map((s) => `${totals[s]} ${s}`);
  const verified = input.findings.filter((f) => f.status === "proven" && f.mark !== "withheld").length;
  const aiOnly = input.findings.filter(unticked).length;
  const { passed, flagged, notRun } = input.coverage;
  return [
    "The AI's written summary did not pass code's checks twice, so it is not shown.",
    `Code verified ${verified} finding${verified === 1 ? "" : "s"}${bySeverity.length ? ` (${bySeverity.join(", ")})` : ""}.`,
    `${aiOnly} AI result${aiOnly === 1 ? "" : "s"} could not be confirmed by code.`,
    `Code ran ${passed + flagged + notRun.length} checks: ${passed} passed, ${flagged} flagged and ${notRun.length} could not run.`,
  ].join(" ");
}

function withheld(result: GroundedReport, input: ReportInput): GroundedReport {
  const { cleanBill: _cleanBill, analysis: _analysis, ...rest } = result;
  return { ...rest, headline: "Report withheld", summary: codeSummary(input), byCode: true };
}

export async function writeReport(
  deps: AuditDeps,
  ctx: Prepared,
  input: ReportInput,
): Promise<GroundedReport> {
  const placeholders = placeholdersOf(input);
  const values = Object.fromEntries(placeholders.map((p) => [p.key, p.value]));
  // Numbers inside a column name, a title or a claim are already code's (or grounded): they count as labels.
  const labels = [...columnLabels(ctx), ...input.findings.flatMap((f) => [f.title, f.claim])];
  // Every AI result, ticked or not, and every finding code found that the Skeptic did not reject.
  const shown = input.findings.filter((f) => f.status === "proven" || f.origin === "ai");
  const results = shown.map((f) => ({
    id: f.id,
    mark: f.mark ?? "verified",
    origin: f.origin ?? "code",
    ...(f.status === "proven" && f.severity ? { severity: f.severity } : {}),
    claim: f.claim,
  }));
  let feedback: string[] = [];
  for (let round = 0; round < 2; round += 1) {
    // Haiku writes first; a draft that fails grounding is rewritten once by Sonnet with code's feedback (AC-31).
    const draft = {
      domain: input.run.pack,
      results,
      placeholders: placeholders.map(({ key, meaning }) => ({ key, meaning })),
      feedback,
    };
    const { output } = await ask(deps.call, reporter, draft, round === 0 ? undefined : "strong");
    const result = groundDraft(output, values, labels);
    await deps.emit("report.grounded", "grounding", {
      ok: result.ok,
      numbers: result.numbers,
      traced: result.traced,
      round,
    });
    if (result.ok) return result;
    if (round === 1) return withheld(result, input);
    feedback = [
      `Use placeholders instead of these numbers, and keep to the limits: ${result.untraced.join(", ")}`,
    ];
  }
  throw new Error("unreachable");
}
