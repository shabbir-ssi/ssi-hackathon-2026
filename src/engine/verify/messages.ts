import { display } from "../grounding/grounding";
import type { ToolName, ToolOutput } from "../tools/types";
import type { ToolCall } from "./verifier";

/**
 * The claim of a finding code found on its own (spec §10.2, AC-42): one fixed sentence per tool, filled by
 * code from the tool's own result. No model writes or edits it. `{hits}` is the count the tool measured,
 * `{where}` and `{detail}` come from its first hit, `{title}` is the call's title.
 */
const MESSAGES: Record<ToolName, string> = {
  completeness: "{hits} column(s) have too many empty cells, for example {where}: {detail}.",
  validity: "{hits} value(s) do not fit their column's type, for example {where}: {detail}.",
  uniqueness: "{hits} row(s) repeat an earlier row exactly, for example {where}.",
  consistency: "{hits} value(s) break a consistency rule, for example {where}: {detail}.",
  currency: "The data may be out of date: {detail}.",
  format_limit_truncation: "The row count sits at a file-format limit, so rows may be cut off: {detail}.",
  range_omits_adjacent: "{hits} formula range(s) leave out adjacent cells, for example {where}: {detail}.",
  inconsistent_formula: "{hits} formula(s) differ from their neighbours, for example {where}: {detail}.",
  hardcoded_constant: "{hits} formula(s) contain a typed-in number, for example {where}: {detail}.",
  error_values: "{hits} cell(s) hold a spreadsheet error, for example {where}: {detail}.",
  id_mangled_to_date: "{hits} identifier(s) look converted to dates, for example {where}: {detail}.",
  totals_tie_out: "{hits} total row(s) do not equal the rows they sum, for example {where}: {detail}.",
  aggregation_mismatch: "{hits} total(s) are aggregated the wrong way, for example {where}: {detail}.",
  key_uniqueness: "{hits} row(s) repeat a key that should be unique, for example {where}: {detail}.",
  cross_field_rule: "{hits} row(s) break the rule “{title}”, for example {where}: {detail}.",
  foreign_key: "{hits} value(s) point at a record that does not exist, for example {where}: {detail}.",
  cycle_detection: "{hits} record(s) sit in a reporting loop, for example {where}: {detail}.",
  category_variants: "{hits} value(s) are spelling variants of another value, for example {where}: {detail}.",
  injection_scan:
    "{hits} cell(s) hold instruction-like text, for example {where}. It was treated as data and not followed.",
  modified_z: "{hits} value(s) sit far outside the column's usual range, for example {where}: {detail}.",
  tukey_fences: "{hits} value(s) sit far outside the column's usual range, for example {where}: {detail}.",
  mann_kendall: "A trend over time: {detail}. A pattern, not a cause.",
  theil_sen: "The slope over time was measured for “{title}”.",
  pettitt: "A change point over time: {detail}. A pattern, not a cause.",
  ols: "A regression was measured for “{title}”.",
  spearman_bh: "{hits} column pair(s) move together, for example {where}: {detail}. A relation, not a cause.",
  fisher_exact: "Two groups differ more than chance explains: {detail}. An association, not a cause.",
  benford: "First digits do not follow the expected pattern: {detail}.",
  impact_ratio: "{hits} group(s) fall under the four-fifths selection screen, for example {where}: {detail}.",
  pay_gap: "The gender pay gap was measured; the figures are on the Formulas & methods panel.",
  constant_column: "A column carries no information: {detail} ({where}).",
  hidden_nulls:
    "{hits} cell(s) hold a placeholder standing in for a missing value, for example {where}: {detail}.",
  duplicate_ignoring_id:
    "{hits} row(s) match another row in every column except the id, for example {where}: {detail}.",
  id_gaps: "The id sequence has gaps: {detail} ({where}).",
  functional_dependency: "Two columns carry the same information: {detail} ({where}).",
  threshold_dependency: "One column is fully decided by a cut point on another: {detail}.",
  conditional_constant: "Two related columns are coded two ways in {hits} row(s): {detail}.",
  arithmetic_identity:
    "{hits} row(s) break an arithmetic relation between columns, for example {where}: {detail}.",
  noise_column: "A column looks like random noise: {detail} ({where}).",
  collinear_pair: "Two columns move almost exactly together ({where}): {detail}.",
  outliers: "{hits} value(s) sit far outside the column's usual range, for example {where}: {detail}.",
  class_balance: "The outcome is imbalanced: {detail}.",
  group_rates:
    "The outcome rate differs across the groups of {hits} column(s), for example {where}: {detail}. An association, not a cause.",
  target_leakage: "A column gives the outcome away: {detail}.",
  time_axis: "The file is a single snapshot in time ({detail}).",
};

const hitCount = (output: ToolOutput) => Number(output.measures.hits ?? output.hits.length);

/** The code-written claim for one call's result. */
export function claimFor(call: Pick<ToolCall, "tool" | "title">, output: ToolOutput): string {
  const [first] = output.hits;
  const parts: Record<string, string> = {
    hits: display(hitCount(output)),
    where: first?.where ?? call.title,
    detail: first?.detail ?? call.title,
    title: call.title,
  };
  return MESSAGES[call.tool].replace(/\{(hits|where|detail|title)\}/g, (_m, key: string) => parts[key] ?? "");
}
