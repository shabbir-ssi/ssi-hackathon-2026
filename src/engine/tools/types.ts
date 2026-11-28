import type { z } from "zod";
import type { Cell, Dataset } from "../dataset/types";

/**
 * The rules catalogue (spec §5.9, must not change): every check is one tool with a fixed name. Packs and
 * agents can only name a tool and pass arguments; the code behind the name decides what counts as a hit.
 */
export const QUALITY_TOOLS = ["completeness", "validity", "uniqueness", "consistency", "currency"] as const;

export const INTEGRITY_TOOLS = [
  "format_limit_truncation",
  "range_omits_adjacent",
  "inconsistent_formula",
  "hardcoded_constant",
  "error_values",
  "id_mangled_to_date",
  "totals_tie_out",
  "aggregation_mismatch",
  "key_uniqueness",
  "cross_field_rule",
  "foreign_key",
  "cycle_detection",
  "category_variants",
  "injection_scan",
] as const;

export const STATISTICS_TOOLS = [
  "modified_z",
  "tukey_fences",
  "mann_kendall",
  "theil_sen",
  "pettitt",
  "ols",
  "spearman_bh",
  "fisher_exact",
  "benford",
] as const;

export const HR_TOOLS = ["impact_ratio", "pay_gap"] as const;

/** Amendment A1 (spec §10.5): structure, relationship, outlier, outcome and time checks run on every file. */
export const STRUCTURE_TOOLS = [
  "constant_column",
  "hidden_nulls",
  "duplicate_ignoring_id",
  "id_gaps",
] as const;

export const RELATIONSHIP_TOOLS = [
  "functional_dependency",
  "threshold_dependency",
  "conditional_constant",
  "arithmetic_identity",
  "noise_column",
  "collinear_pair",
] as const;

export const OUTCOME_TOOLS = ["class_balance", "group_rates", "target_leakage"] as const;

export const DISCOVERY_TOOLS = [
  ...STRUCTURE_TOOLS,
  ...RELATIONSHIP_TOOLS,
  "outliers",
  ...OUTCOME_TOOLS,
  "time_axis",
] as const;

export const TOOL_NAMES = [
  ...QUALITY_TOOLS,
  ...INTEGRITY_TOOLS,
  ...STATISTICS_TOOLS,
  ...HR_TOOLS,
  ...DISCOVERY_TOOLS,
] as const;
export type ToolName = (typeof TOOL_NAMES)[number];
export type ToolFamily = "quality" | "integrity" | "statistics" | "hr";

/** One place a tool found something: always traceable to a cell, line, path or formula. */
export interface Hit {
  table: string;
  /** Human-readable location from `locate`, e.g. "Sheet1!C14" or "line 7, amount". */
  where: string;
  row?: number;
  column?: string;
  value?: Cell;
  detail: string;
}

export interface ToolOutput {
  applicable: boolean;
  /** Why the tool did not apply (too few values, no formulas, …). */
  reason?: string;
  hits: Hit[];
  /** Numbers the tool measured (rates, p-values, totals), shown on the Formulas & methods panel. */
  measures: Record<string, number | string | null>;
}

export interface Tool<A = unknown> {
  name: ToolName;
  family: ToolFamily;
  /** The rule in one line, with its threshold, for the Formulas & methods panel. */
  rule: string;
  args: z.ZodType<A>;
  run: (dataset: Dataset, args: A) => ToolOutput;
}

/** Hits are capped so one broken column cannot flood a report; `measures.hits` keeps the true count. */
export const MAX_HITS = 200;

export function output(hits: Hit[], measures: ToolOutput["measures"] = {}): ToolOutput {
  return { applicable: true, hits: hits.slice(0, MAX_HITS), measures: { hits: hits.length, ...measures } };
}

export function notApplicable(reason: string): ToolOutput {
  return { applicable: false, reason, hits: [], measures: {} };
}
