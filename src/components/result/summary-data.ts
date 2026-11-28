import { HR_TOOLS, QUALITY_TOOLS, STATISTICS_TOOLS, type ToolFamily } from "@/engine/tools/types";
import type { Finding } from "@/engine/verify/findings";
import type { Severity } from "@/engine/verify/severity";

/** Pure helpers behind the summary cards. Counts only; the model never supplies a number shown here. */
export type SeverityGroupId = "high" | "medium" | "low" | "observation";

export interface SeverityGroup {
  id: SeverityGroupId;
  label: string;
  count: number;
}

const GROUPS: { id: SeverityGroupId; label: string; severities: Severity[] }[] = [
  { id: "high", label: "High", severities: ["security", "critical", "high"] },
  { id: "medium", label: "Medium", severities: ["medium"] },
  { id: "low", label: "Low", severities: ["low"] },
  { id: "observation", label: "Observation", severities: ["observation"] },
];

const ORDER: Severity[] = ["security", "critical", "high", "medium", "low", "observation"];

/** A proven finding always carries a severity; an AI result without the tick carries none (spec §10.2). */
export type ProvenFinding = Finding & { severity: Severity };

export const proven = (findings: Finding[]) =>
  findings.filter((f): f is ProvenFinding => f.status === "proven" && f.severity !== undefined);

/** Proven findings by severity band. "High" counts security, critical and high, as the old strip did. */
export function severityGroups(findings: Finding[]): SeverityGroup[] {
  const kept = proven(findings);
  return GROUPS.map((g) => ({
    id: g.id,
    label: g.label,
    count: kept.filter((f) => g.severities.includes(f.severity)).length,
  }));
}

export function severityGroupOf(severity: Severity): SeverityGroupId {
  return GROUPS.find((g) => g.severities.includes(severity))?.id ?? "observation";
}

/** The most severe proven findings, ties broken by hit count. */
export function topFindings(findings: Finding[], limit = 3): ProvenFinding[] {
  return proven(findings)
    .map((f, i) => ({ f, i }))
    .sort(
      (a, b) => ORDER.indexOf(a.f.severity) - ORDER.indexOf(b.f.severity) || b.f.hits - a.f.hits || a.i - b.i,
    )
    .slice(0, limit)
    .map(({ f }) => f);
}

/** Which catalogue family a finding's tool belongs to (spec §5.9), for its icon. */
export function findingFamily(finding: Pick<Finding, "tool" | "kind">): ToolFamily | "security" {
  if (finding.kind === "security") return "security";
  const has = (list: readonly string[]) => list.includes(finding.tool);
  if (has(QUALITY_TOOLS)) return "quality";
  if (has(STATISTICS_TOOLS)) return "statistics";
  if (has(HR_TOOLS)) return "hr";
  return "integrity";
}

export function checkCounts(calls: { hits: number; mandatory: boolean }[]) {
  return {
    run: calls.length,
    flagged: calls.filter((c) => c.hits > 0).length,
    mandatory: calls.filter((c) => c.mandatory).length,
  };
}

/**
 * Counts for a whole plan. Since the result keeps only the calls worth a row, the totals come from `byTool`;
 * a result stored before that field lists every call, so its calls are counted.
 */
export function planCounts(plan: {
  calls: { hits: number; mandatory: boolean }[];
  byTool?: { planned: number; flagged: number }[];
}) {
  if (!plan.byTool) return checkCounts(plan.calls);
  const run = plan.byTool.reduce((n, t) => n + t.planned, 0);
  return { run, flagged: plan.byTool.reduce((n, t) => n + t.flagged, 0), mandatory: run };
}

/** Share of a whole as a 0–100 width, safe for an empty whole. */
export const share = (part: number, whole: number) => (whole > 0 ? (part / whole) * 100 : 0);

/** The words beside each mark (spec §5.3 "How a result is shown"). */
export const MARK_LABEL: Record<NonNullable<Finding["mark"]>, string> = {
  verified: "verified by code",
  not_checkable: "code could not check this",
  no_support: "code checked and found no support",
  withheld: "withheld: it stated a number code did not compute",
};

const isAi = (f: Finding) => f.origin === "ai";
const rank = (f: Finding) => ORDER.indexOf(f.severity ?? "observation");

/**
 * The Findings panel's order (AC-57): the AI's results first, each with its mark, then the findings code
 * verified, then the ones the Skeptic rejected. Results stored before marks existed count as code's own.
 */
export function findingSections(findings: readonly Finding[]) {
  const code = findings.filter((f) => !isAi(f));
  const verified = code.filter((f) => f.status === "proven").sort((a, b) => rank(a) - rank(b));
  return { ai: findings.filter(isAi), verified, rejected: code.filter((f) => f.status === "rejected") };
}

/** AI results without the tick: shown, never counted in the severity totals (AC-22). */
export const untickedAi = (findings: readonly Finding[]) =>
  findings.filter((f) => isAi(f) && f.mark !== "verified").length;

/** The "checks run" card: passed, flagged and not run, with the not-run reasons (§5.3 "Coverage"). */
export function checksRun(coverage: {
  passed: number;
  flagged: number;
  notRun: { title: string; reason: string }[];
}) {
  const total = coverage.passed + coverage.flagged + coverage.notRun.length;
  return { total, passed: coverage.passed, flagged: coverage.flagged, notRun: coverage.notRun };
}

/** The label a summary carries: written by code after two failed drafts, or a sentence still flagged by System 1. */
export function reportNote(report: { byCode?: boolean; flagged?: string[] }): string | undefined {
  if (report.byCode) return "Summary written by code";
  return report.flagged && report.flagged.length > 0 ? "Some sentences flagged by System 1" : undefined;
}
