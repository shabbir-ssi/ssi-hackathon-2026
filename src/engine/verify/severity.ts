import type { ToolName, ToolOutput } from "../tools/types";

/**
 * Severity rubric (spec §5.9.6), decided by code from the tool and its reach. The skeptic may lower a
 * severity or reject a finding, never raise it.
 */
export const SEVERITIES = ["critical", "high", "medium", "low", "observation", "security"] as const;
export type Severity = (typeof SEVERITIES)[number];

/** Order for "lower than": security and observation stand apart from the defect scale. */
const RANK: Record<Severity, number> = {
  critical: 4,
  high: 3,
  medium: 2,
  low: 1,
  observation: 0,
  security: 5,
};

const UNUSABLE: ToolName[] = ["format_limit_truncation"];
const HIGH_BY_NATURE: ToolName[] = [
  "key_uniqueness",
  "foreign_key",
  "totals_tie_out",
  "aggregation_mismatch",
  "impact_ratio",
  "cycle_detection",
  "duplicate_ignoring_id",
  "arithmetic_identity",
  "target_leakage",
];
const PRACTICE: ToolName[] = [
  "hardcoded_constant",
  "category_variants",
  "completeness",
  "constant_column",
  "id_gaps",
  "functional_dependency",
  "threshold_dependency",
  "class_balance",
  "time_axis",
];
const STATISTICAL: ToolName[] = [
  "modified_z",
  "tukey_fences",
  "mann_kendall",
  "theil_sen",
  "pettitt",
  "ols",
  "spearman_bh",
  "fisher_exact",
  "benford",
  "pay_gap",
  "noise_column",
  "collinear_pair",
  "outliers",
  "group_rates",
];
const PRACTICE_RULES = new Set(["round", "period_end", "rare", "weekday"]);

export interface SeverityInput {
  tool: ToolName;
  output: ToolOutput;
  rows: number;
  /** The cross_field_rule kind, when the tool is cross_field_rule. */
  ruleKind?: string;
}

function share({ output, rows }: SeverityInput): number {
  const hits = Number(output.measures.hits ?? output.hits.length);
  return rows === 0 ? 0 : hits / rows;
}

/** The rubric as ordered rules: the first that matches decides. */
const RULES: [(i: SeverityInput) => boolean, Severity | ((i: SeverityInput) => Severity)][] = [
  [(i) => i.tool === "injection_scan", "security"],
  [(i) => STATISTICAL.includes(i.tool), "observation"],
  [
    (i) => UNUSABLE.includes(i.tool) || (i.tool === "cross_field_rule" && i.ruleKind === "group_balance"),
    "critical",
  ],
  [(i) => i.tool === "error_values", (i) => (share(i) >= 0.05 ? "critical" : "high")],
  [(i) => HIGH_BY_NATURE.includes(i.tool) || share(i) >= 0.05, "high"],
  [(i) => PRACTICE.includes(i.tool) || PRACTICE_RULES.has(i.ruleKind ?? ""), "low"],
];

export function severityOf(input: SeverityInput): Severity {
  const rule = RULES.find(([test]) => test(input));
  if (!rule) return "medium";
  const [, result] = rule;
  return typeof result === "function" ? result(input) : result;
}

/** The skeptic's proposed severity, accepted only when it is not higher than code's. */
export function lowerOnly(current: Severity, proposed: Severity | null): Severity {
  if (!proposed || current === "security" || proposed === "security") return current;
  return RANK[proposed] < RANK[current] ? proposed : current;
}
