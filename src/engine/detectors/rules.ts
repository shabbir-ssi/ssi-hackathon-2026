import { z } from "zod";
import type { Cell, Table } from "../dataset/types";
import { sum } from "../stats/basic";
import { findColumn, findTable, hitAt, tableArg } from "../tools/table";
import { output, type Hit, type Tool } from "../tools/types";

/**
 * Cross-field rules (spec §5.9.2 `cross_field_rule`): a small declarative language so packs state checks as
 * data ("end ≥ start", "debits = credits per entry", "≤ 24 h per person per day") instead of new code.
 */
const col = z.string().min(1);
const op = z.enum(["<", "<=", ">", ">=", "==", "!="]);
const scalar = z.union([z.string(), z.number(), z.boolean()]);

const condition = z.strictObject({ column: col, op, value: z.union([z.number(), z.string()]) });
type Condition = z.infer<typeof condition>;

export const ruleSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("compare"), left: col, op, right: col }),
  z.strictObject({ kind: z.literal("compare_value"), column: col, op, value: z.number() }),
  z.strictObject({
    kind: z.literal("required_if"),
    when: col,
    equals: z.union([scalar, z.array(scalar).min(1)]),
    then: col,
  }),
  /** Without `group`, the whole table must balance (a trial balance nets to zero). */
  z.strictObject({ kind: z.literal("group_balance"), group: col.optional(), debit: col, credit: col }),
  z.strictObject({
    kind: z.literal("group_sum_max"),
    group: z.array(col).min(1).max(3),
    column: col,
    max: z.number(),
  }),
  z.strictObject({ kind: z.literal("weekday"), column: col, allowed: z.array(z.int().min(0).max(6)).min(1) }),
  z.strictObject({ kind: z.literal("value_in"), column: col, allowed: z.array(scalar).min(1) }),
  /** Values used by fewer than `maxShare` of rows: unusual accounts or users in journal-entry testing. */
  z.strictObject({ kind: z.literal("rare"), column: col, maxShare: z.number().gt(0).max(0.2) }),
  /** Dates in the last `days` days of their month: period-end entries. */
  z.strictObject({ kind: z.literal("period_end"), column: col, days: z.int().min(1).max(10) }),
  /** Amounts that are an exact multiple of `multiple` (round-number entries). */
  z.strictObject({ kind: z.literal("round"), column: col, multiple: z.number().positive() }),
  /** When `if` holds on a row, `then` must hold too (education level ≥ 3 implies age ≥ 21). */
  z.strictObject({ kind: z.literal("implies"), if: condition, then: condition }),
]);
export type Rule = z.infer<typeof ruleSchema>;

const COMPARE: Record<z.infer<typeof op>, (a: number | string, b: number | string) => boolean> = {
  "<": (a, b) => a < b,
  "<=": (a, b) => a <= b,
  ">": (a, b) => a > b,
  ">=": (a, b) => a >= b,
  "==": (a, b) => a === b,
  "!=": (a, b) => a !== b,
};

const comparable = (v: Cell): v is number | string =>
  typeof v === "number" || (typeof v === "string" && v !== "");

/** Whether a cell meets a condition; null when it cannot be compared (empty, or a different type). */
function meets(v: Cell, c: Condition): boolean | null {
  return comparable(v) && typeof v === typeof c.value ? COMPARE[c.op](v, c.value) : null;
}
const said = (c: Condition) => `${c.column} ${c.op} ${c.value}`;

function rows(table: Table): number[] {
  return Array.from({ length: table.rows }, (_, r) => r);
}

function groups(table: Table, columns: string[]): Map<string, number[]> {
  const refs = columns.map((c) => findColumn(table, c));
  const out = new Map<string, number[]>();
  for (const r of rows(table)) {
    const key = JSON.stringify(refs.map((ref) => ref.values[r] ?? null));
    out.set(key, [...(out.get(key) ?? []), r]);
  }
  return out;
}

const groupTotal = (values: readonly Cell[], rs: number[]) =>
  sum(rs.map((r) => values[r]).filter((v): v is number => typeof v === "number"));

const CHECKS: { [K in Rule["kind"]]: (table: Table, rule: Extract<Rule, { kind: K }>) => Hit[] } = {
  compare(table, rule) {
    const left = findColumn(table, rule.left);
    const right = findColumn(table, rule.right);
    return rows(table).flatMap((r) => {
      const a = left.values[r] ?? null;
      const b = right.values[r] ?? null;
      if (!comparable(a) || !comparable(b) || COMPARE[rule.op](a, b)) return [];
      return [hitAt(left, r, `${rule.left} ${String(a)} is not ${rule.op} ${rule.right} ${String(b)}`)];
    });
  },
  compare_value(table, rule) {
    const ref = findColumn(table, rule.column);
    return ref.values.flatMap((v, r) =>
      typeof v === "number" && !COMPARE[rule.op](v, rule.value)
        ? [hitAt(ref, r, `${v} is not ${rule.op} ${rule.value}`)]
        : [],
    );
  },
  required_if(table, rule) {
    const when = findColumn(table, rule.when);
    const then = findColumn(table, rule.then);
    const triggers = (Array.isArray(rule.equals) ? rule.equals : [rule.equals]) as Cell[];
    return rows(table).flatMap((r) =>
      triggers.includes(when.values[r] ?? null) && (then.values[r] ?? null) === null
        ? [hitAt(then, r, `${rule.then} is empty although ${rule.when} is ${String(when.values[r])}`)]
        : [],
    );
  },
  group_balance(table, rule) {
    const debit = findColumn(table, rule.debit);
    const credit = findColumn(table, rule.credit);
    const sets = rule.group ? groups(table, [rule.group]) : new Map([['["all"]', rows(table)]]);
    return [...sets].flatMap(([key, rs]) => {
      const gap = Math.round((groupTotal(debit.values, rs) - groupTotal(credit.values, rs)) * 100) / 100;
      const label = rule.group ? `${rule.group} ${String((JSON.parse(key) as Cell[])[0])}` : "the table";
      return Math.abs(gap) > 0.005 ? [hitAt(debit, rs[0] ?? 0, `${label} is out of balance by ${gap}`)] : [];
    });
  },
  group_sum_max(table, rule) {
    const ref = findColumn(table, rule.column);
    return [...groups(table, rule.group)].flatMap(([key, rs]) => {
      const total = groupTotal(ref.values, rs);
      return total > rule.max
        ? [hitAt(ref, rs[0] ?? 0, `${(JSON.parse(key) as Cell[]).join(" / ")} totals ${total} > ${rule.max}`)]
        : [];
    });
  },
  weekday(table, rule) {
    const ref = findColumn(table, rule.column);
    return ref.values.flatMap((v, r) => {
      const day = typeof v === "string" ? new Date(`${v.slice(0, 10)}T00:00:00Z`).getUTCDay() : Number.NaN;
      return Number.isNaN(day) || rule.allowed.includes(day)
        ? []
        : [hitAt(ref, r, `${v} falls on a non-working day`)];
    });
  },
  value_in(table, rule) {
    const ref = findColumn(table, rule.column);
    const allowed = rule.allowed as Cell[];
    return ref.values.flatMap((v, r) =>
      v !== null && !allowed.includes(v)
        ? [hitAt(ref, r, `${String(v)} is not one of ${allowed.join(", ")}`)]
        : [],
    );
  },
  rare(table, rule) {
    const ref = findColumn(table, rule.column);
    const counts = new Map<Cell, number>();
    for (const v of ref.values) if (v !== null) counts.set(v, (counts.get(v) ?? 0) + 1);
    const limit = rule.maxShare * table.rows;
    return ref.values.flatMap((v, r) =>
      v !== null && (counts.get(v) ?? 0) < limit
        ? [hitAt(ref, r, `${String(v)} appears in only ${counts.get(v)} row(s)`)]
        : [],
    );
  },
  period_end(table, rule) {
    const ref = findColumn(table, rule.column);
    return ref.values.flatMap((v, r) => {
      if (typeof v !== "string") return [];
      const date = new Date(`${v.slice(0, 10)}T00:00:00Z`);
      const monthEnd = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
      return monthEnd - date.getUTCDate() < rule.days
        ? [hitAt(ref, r, `${v} is in the last ${rule.days} days of the month`)]
        : [];
    });
  },
  round(table, rule) {
    const ref = findColumn(table, rule.column);
    return ref.values.flatMap((v, r) =>
      typeof v === "number" && v !== 0 && v % rule.multiple === 0
        ? [hitAt(ref, r, `${v} is a round multiple of ${rule.multiple}`)]
        : [],
    );
  },
  implies(table, rule) {
    const when = findColumn(table, rule.if.column);
    const then = findColumn(table, rule.then.column);
    return rows(table).flatMap((r) =>
      meets(when.values[r] ?? null, rule.if) === true && meets(then.values[r] ?? null, rule.then) === false
        ? [hitAt(then, r, `${said(rule.if)} but ${rule.then.column} is ${String(then.values[r])}`)]
        : [],
    );
  },
};

export function checkRule(table: Table, rule: Rule): Hit[] {
  return (CHECKS[rule.kind] as (t: Table, r: Rule) => Hit[])(table, rule);
}

const ruleArgs = tableArg.extend({ rule: ruleSchema });

export const crossFieldRule: Tool<z.infer<typeof ruleArgs>> = {
  name: "cross_field_rule",
  family: "integrity",
  rule: "a rule broken: compare, required-if, implies (when A holds, B must hold), group balance, group total cap or working days",
  args: ruleArgs,
  run(dataset, { table, rule }) {
    return output(checkRule(findTable(dataset, table), rule), { rule: rule.kind });
  },
};
