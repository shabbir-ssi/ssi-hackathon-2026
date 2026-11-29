import "server-only";
import { ground } from "@/engine/grounding/grounding";
import type { Analysis } from "@/engine/profile/analysis";
import type { Coverage } from "@/engine/tools/candidates";
import { severityTotals, type Finding } from "@/engine/verify/findings";
import type { PackRun } from "@/packs";
import { ask } from "../agents/agent";
import { reporter, type Report } from "../agents/reporter";
import { columnLabels } from "./audit-ai";
import type { S1Judgement } from "../system1/types";
import { claimCheck, claimFacts, sentencesOf, type ClaimCheck } from "./audit-claims";
import type { Prepared } from "./audit-prepare";
import type { StagedDeps } from "./audit-system1";

/**
 * Stage 6 (spec §5.3): the Reporter writes with placeholders, code fills them, and the grounding check
 * traces every number left in the prose. A report that still holds an untraced number after one rewrite is
 * withheld.
 */
const ANALYSIS_WORDS = 120;

export interface GroundedReport {
  headline: string;
  summary: string;
  /** Results stored before 2026-11-29 carry the Reporter's three questions; the AI analyst writes them now. */
  questions?: string[];
  /** What code checked and found in order. Absent on results stored by earlier builds. */
  cleanBill?: string;
  /** What the analysis block shows, in at most 120 words. Absent on older results. */
  analysis?: string;
  ok: boolean;
  numbers: number;
  traced: number;
  untraced: string[];
  /** True when both drafts failed and the summary is code's fixed sentences with the counts (AC-31). */
  byCode?: boolean;
  /** Sentences still flagged by System 1's claim check after the one rewrite, shown "flagged by System 1". */
  flagged?: string[];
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

/** The analysis block and pack metrics as whole sentences, for the claim check's facts. */
export function keyLines({ analysis, run }: Pick<ReportInput, "analysis" | "run">): string[] {
  const { overview, outcome } = analysis;
  const [strongest] = analysis.relationships;
  const metrics = run.metrics.flatMap((m) => (typeof m.value === "number" ? [`${m.label} ${m.value}`] : []));
  return [
    `The file has ${overview.rows} rows and ${overview.columns} columns, with ${overview.emptyCells} empty cells.`,
    ...(outcome
      ? [
          `${outcome.column} is the positive value in ${Math.round(outcome.positiveShare * 1000) / 10} percent of rows, broken down by ${outcome.breakdowns.length} category columns.`,
        ]
      : []),
    ...(strongest
      ? [
          `The most related pair is ${strongest.a} and ${strongest.b}, with a rank correlation of ${Math.round(strongest.rho * 100) / 100}; a correlation shows an association, never a cause.`,
        ]
      : []),
    ...(metrics.length ? [`Metrics computed by code: ${metrics.join("; ")}.`] : []),
  ];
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

/** Code's feedback for the Sonnet rewrite: the untraced numbers, or the sentences the claim check flagged. */
function feedbackOf(result: GroundedReport, flagged: readonly string[]): string[] {
  if (!result.ok)
    return [
      `Use placeholders instead of these numbers, and keep to the limits: ${result.untraced.join(", ")}`,
    ];
  return [
    `System 1's claim check flagged these sentences as not following from code's facts, as claiming a cause, or as judging a person; rewrite them: ${flagged.join(" | ")}`,
  ];
}

/** The claim check on a grounded draft's sentences, numbers filled (stage 6). An ungrounded draft is not asked. */
function checkDraft(deps: StagedDeps, result: GroundedReport, facts: readonly string[]): Promise<ClaimCheck> {
  if (!result.ok) return Promise.resolve({ flagged: [], judgements: [] });
  const sentences = sentencesOf([result.headline, result.summary, result.cleanBill, result.analysis]);
  return claimCheck(deps, sentences, facts);
}

/** Verified results by severity first, then the AI results without a tick. */
const reportRank = (f: Finding) =>
  f.status === "proven" && f.mark !== "withheld" && (f.mark ?? "verified") === "verified"
    ? SEVERITY_ORDER.indexOf(f.severity ?? "observation")
    : SEVERITY_ORDER.length;

function resultsOf(findings: readonly Finding[]) {
  // Every AI result, ticked or not, and every finding code found that the Skeptic did not reject.
  return findings
    .filter((f) => f.status === "proven" || f.origin === "ai")
    .sort((a, b) => reportRank(a) - reportRank(b))
    .map((f) => ({
      id: f.id,
      mark: f.mark ?? "verified",
      origin: f.origin ?? "code",
      ...(f.status === "proven" && f.severity ? { severity: f.severity } : {}),
      claim: f.claim,
    }));
}

export interface WrittenReport {
  report: GroundedReport;
  /** The claim check's judgements, for `AuditResult.system1`. */
  judgements: S1Judgement[];
}

/**
 * Stage 6: Haiku writes; code fills the placeholders and traces every number; System 1 checks each sentence. A
 * draft that fails grounding or has a flagged sentence is rewritten once by Sonnet with code's feedback (AC-31).
 * If the rewrite fails grounding, code writes the summary; if it still has flagged sentences, they are kept and
 * shown "flagged by System 1".
 */
export async function writeReport(
  deps: StagedDeps,
  ctx: Prepared,
  input: ReportInput,
): Promise<WrittenReport> {
  const placeholders = placeholdersOf(input);
  const values = Object.fromEntries(placeholders.map((p) => [p.key, p.value]));
  // Numbers inside a column name, a title or a claim are already code's (or grounded): they count as labels.
  // Numbers inside a metric's name ("Top-10 customer share") are labels too.
  const labels = [
    ...columnLabels(ctx),
    ...input.findings.flatMap((f) => [f.title, f.claim]),
    ...input.run.metrics.map((m) => m.label),
  ];
  const facts = claimFacts(input.findings, input.coverage, keyLines(input));
  const judgements: S1Judgement[] = [];
  const base = { domain: input.run.pack, results: resultsOf(input.findings) };
  const keys = placeholders.map(({ key, meaning }) => ({ key, meaning }));
  let feedback: string[] = [];
  for (let round = 0; round < 2; round += 1) {
    const draft = { ...base, placeholders: keys, feedback };
    const { output } = await ask(deps.call, reporter, draft, round === 0 ? undefined : "strong");
    const result = groundDraft(output, values, labels);
    const claims = await checkDraft(deps, result, facts);
    judgements.push(...claims.judgements);
    const { numbers, traced } = result;
    await deps.emit("report.grounded", "grounding", {
      ok: result.ok,
      numbers,
      traced,
      round,
      flagged: claims.flagged.length,
    });
    if (result.ok && claims.flagged.length === 0) return { report: result, judgements };
    if (round === 1) {
      const report = result.ok ? { ...result, flagged: claims.flagged } : withheld(result, input);
      return { report, judgements };
    }
    feedback = feedbackOf(result, claims.flagged);
  }
  throw new Error("unreachable");
}
