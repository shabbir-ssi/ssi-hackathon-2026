import "server-only";
import type { Table } from "@/engine/dataset/types";
import type { ToolName } from "@/engine/tools/types";
import type { PackRun } from "@/packs";

/**
 * Audit-rule questions in Ask (spec §5.3 answer types, "Audit question listing records"): a question in the
 * words of one of the pack's checks ("posted by an unusual user") is answered by that check's definition. Code
 * words each definition from the check's own arguments and the Ask key writes SQL from it, so the key never
 * invents the rule or its threshold.
 */
export interface AuditRule {
  id: string;
  title: string;
  /** The rule in words over the file's own columns, for the Ask key; null for a statistical screen. */
  definition: string | null;
  /** The columns each listed record shows: the record's id, then the columns the rule reads. */
  columns: string[];
}

/** The role that identifies a record in each pack. */
const RECORD_ROLE: Record<string, string> = { ledger: "entry", "sales-orders": "order", hr: "employee" };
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
      definition: definitionOf(check.tool, args),
      columns,
    };
  });
}

/** What the Ask key sees of the rules: the definitions it can write SQL from. */
export const rulesForSql = (rules: readonly AuditRule[] = []) =>
  rules.flatMap((r) =>
    r.definition ? [{ title: r.title, definition: r.definition, columns: r.columns }] : [],
  );
