import "server-only";
import { executePlan, type PlanCube, type PlanOutcome } from "@/engine/cube/plan";
import type { Cell, Dataset, Table } from "@/engine/dataset/types";
import { runTool } from "@/engine/tools/registry";
import type { ToolName } from "@/engine/tools/types";
import type { PackRun } from "@/packs";
import type { MetricResult } from "@/packs/run";
import type { MetricPlan } from "../agents/plan-key";

/**
 * Audit-rule questions in Ask (spec §5.3 answer types, "Audit question listing records"): a question in the
 * words of one of the pack's checks ("posted by an unusual user") is answered by that check. Key 1 names the
 * rule and code runs the pack's own check, listing the records it flags; key 2 writes SQL from the rule's
 * definition, which code words from the same arguments. Neither key invents the rule or its threshold.
 */
export interface AuditRule {
  id: string;
  title: string;
  tool: ToolName;
  args: Record<string, unknown>;
  /** The rule in words over the file's own columns, for the SQL key; null for a statistical screen. */
  definition: string | null;
  /** The columns each listed record shows: the record's id, then the columns the rule reads. */
  columns: string[];
}

/** The role that identifies a record in each pack. */
const RECORD_ROLE: Record<string, string> = { ledger: "entry", "sales-orders": "order", hr: "employee" };
const MAX_ROWS = 50;
const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

interface RuleArgs {
  column?: string;
  rule?: Record<string, unknown>;
}

const text = (v: unknown) => (typeof v === "string" || typeof v === "number" ? String(v) : "");

function ruleColumns(args: RuleArgs): string[] {
  const r = args.rule ?? {};
  return [args.column, r.column, r.left, r.right, r.group].filter((c): c is string => typeof c === "string");
}

function weekdayWords(allowed: unknown): string {
  const days = Array.isArray(allowed) ? allowed.map(Number) : [];
  return WEEKDAY_NAMES.filter((_, i) => !days.includes(i)).join(" or ");
}

const KIND_WORDS: Record<string, (r: Record<string, unknown>) => string> = {
  rare: (r) =>
    `rows whose ${text(r.column)} value appears on fewer than ${Number(r.maxShare) * 100}% of all rows`,
  compare: (r) => `rows where both are filled and ${text(r.left)} ${text(r.op)} ${text(r.right)} is false`,
  compare_value: (r) => `rows where ${text(r.column)} ${text(r.op)} ${text(r.value)} is false`,
  weekday: (r) => `rows where ${text(r.column)} falls on a ${weekdayWords(r.allowed)}`,
  round: (r) => `rows where ${text(r.column)} is a non-zero multiple of ${text(r.multiple)}`,
  period_end: (r) => `rows where ${text(r.column)} is in the last ${text(r.days)} days of its month`,
  group_balance: (r) =>
    r.group
      ? `rows of every ${text(r.group)} whose total ${text(r.debit)} differs from its total ${text(r.credit)}`
      : `every row, when total ${text(r.debit)} differs from total ${text(r.credit)}`,
};

function definitionOf(tool: ToolName, args: RuleArgs): string | null {
  if (tool !== "cross_field_rule" || !args.rule) return null;
  const words = KIND_WORDS[text(args.rule.kind)];
  return words ? words(args.rule) : null;
}

/** The pack's checks that ran, as rules Ask can answer by. */
export function auditRules(run: PackRun, table: Table): AuditRule[] {
  const known = new Set(table.columns.map((c) => c.id));
  const record = run.map[RECORD_ROLE[run.pack] ?? ""];
  return run.checks.map((check, i) => {
    const args = check.args as RuleArgs;
    const columns = [...new Set([record, ...ruleColumns(args)])].filter(
      (c): c is string => typeof c === "string" && known.has(c),
    );
    return {
      id: `rule_${i + 1}`,
      title: check.title,
      tool: check.tool,
      args: check.args,
      definition: definitionOf(check.tool, args),
      columns,
    };
  });
}

/** The distinct records a rule flags, each with the rule's columns (at most 50). */
function runRule(dataset: Dataset, table: Table, rule: AuditRule): PlanOutcome {
  const output = runTool(dataset, rule.tool, rule.args);
  if (!output.applicable)
    return {
      ok: false,
      reason: `the check "${rule.title}" does not apply: ${output.reason ?? ""}`,
      missing: [],
    };
  const index = new Map(table.columns.map((c, i) => [c.id, i]));
  const seen = new Map<string, Record<string, Cell>>();
  for (const hit of output.hits) {
    if (hit.row === undefined) continue;
    const row = Object.fromEntries(
      rule.columns.map((c) => [c, table.values[index.get(c) ?? -1]?.[hit.row ?? 0] ?? null]),
    );
    seen.set(JSON.stringify(row), row);
  }
  const rows = [...seen.values()].slice(0, MAX_ROWS);
  return {
    ok: true,
    result: { columns: rule.columns, rows, suppressed: 0 },
    formula: `the audit check "${rule.title}"${rule.definition ? `: ${rule.definition}` : ""}`,
    rowsUsed: table.rows,
    interpretation: { rule: rule.title },
  };
}

export interface PlanInput {
  dataset: Dataset;
  table: Table;
  /** The file's cube set: key 1 picks one of them; code runs its plan there. */
  cubes: PlanCube[];
  metrics: MetricResult[];
  rules?: AuditRule[];
}

/** Key 1's plan, run by code: a named audit rule runs the pack's check; anything else runs on the cube. */
export function runPlan(plan: MetricPlan, input: PlanInput): PlanOutcome {
  if (plan.kind !== "rule")
    return executePlan(
      { ...plan, kind: plan.kind },
      { table: input.table, cubes: input.cubes, packMetrics: input.metrics },
    );
  const rule = input.rules?.find((r) => r.id === plan.target);
  return rule
    ? runRule(input.dataset, input.table, rule)
    : { ok: false, reason: "the metric planner named no known audit rule", missing: [] };
}

/** What the keys see of the rules: key 1 their ids and titles; key 2 the definitions it can write SQL from. */
export const rulesForPlan = (rules: readonly AuditRule[] = []) =>
  rules.map(({ id, title }) => ({ id, title }));
export const rulesForSql = (rules: readonly AuditRule[] = []) =>
  rules.flatMap((r) =>
    r.definition ? [{ title: r.title, definition: r.definition, columns: r.columns }] : [],
  );
