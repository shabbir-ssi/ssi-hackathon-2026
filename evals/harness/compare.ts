import type { Cell } from "../dataset/types";
import { normalise } from "../tools/table";

/**
 * The comparator (spec §5.3 Ask step 6): do two independently computed results say the same thing? Rows are
 * matched by their text cells (the labels); each plan value must appear in the matching SQL row within
 * rounding (0.01, or one part in a million for large numbers). Column names never matter.
 */
type Row = Record<string, Cell>;

export interface Comparison {
  agree: boolean;
  detail: string;
}

const close = (a: number, b: number) => Math.abs(a - b) <= Math.max(0.01, 1e-6 * Math.abs(b));
const nums = (row: Row) =>
  Object.values(row).filter((v): v is number => typeof v === "number" && Number.isFinite(v));
const key = (row: Row) =>
  Object.values(row)
    .filter((v): v is string => typeof v === "string")
    .map(normalise)
    .sort()
    .join("|");

export function compareResults(plan: readonly Row[], sql: readonly Row[]): Comparison {
  if (plan.length !== sql.length)
    return { agree: false, detail: `plan has ${plan.length} rows, SQL has ${sql.length}` };
  const byKey = new Map(sql.map((r) => [key(r), r]));
  for (const [i, row] of plan.entries()) {
    const other = key(row) ? byKey.get(key(row)) : sql[i];
    if (!other) return { agree: false, detail: `no SQL row for "${key(row)}"` };
    const missing = nums(row).filter((v) => !nums(other).some((w) => close(v, w)));
    if (missing.length > 0)
      return { agree: false, detail: `values differ for "${key(row) || `row ${i + 1}`}"` };
  }
  return { agree: true, detail: `${plan.length} row(s) match` };
}
