import type { Cell } from "@/engine/dataset/types";
import { normalise } from "@/engine/tools/table";

/**
 * The golden eval's result check: does an Ask answer's rows say the same as the answer computed independently
 * in fixtures/qa/build_qa.py? Rows are matched by their text cells (the labels); each expected value must
 * appear in the matching row within rounding (0.01, or one part in a million for large numbers). Column names
 * never matter.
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

export function compareResults(expected: readonly Row[], actual: readonly Row[]): Comparison {
  if (expected.length !== actual.length)
    return { agree: false, detail: `expected ${expected.length} rows, the answer has ${actual.length}` };
  const byKey = new Map(actual.map((r) => [key(r), r]));
  for (const [i, row] of expected.entries()) {
    const other = key(row) ? byKey.get(key(row)) : actual[i];
    if (!other) return { agree: false, detail: `no answer row for "${key(row)}"` };
    const missing = nums(row).filter((v) => !nums(other).some((w) => close(v, w)));
    if (missing.length > 0)
      return { agree: false, detail: `values differ for "${key(row) || `row ${i + 1}`}"` };
  }
  return { agree: true, detail: `${expected.length} row(s) match` };
}
