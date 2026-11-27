import { RATE_NAME, TOTAL_LABEL } from "../dataset/names";
import type { Table } from "../dataset/types";
import { mean, sum } from "../stats/basic";
import { columnsOf, findTable, hitAt, tableArg, type ColumnRef } from "../tools/table";
import { output, type Hit, type Tool } from "../tools/types";

/**
 * Total rows ("Total", "Subtotal", "Grand total") checked against the rows they cover. One classifier feeds
 * two tools: `totals_tie_out` (the total is simply wrong) and `aggregation_mismatch` (it is the right
 * number for the wrong aggregation: a summed rate or an averaged amount).
 */

type Verdict = { kind: "mismatch" | "wrong_aggregation"; detail: string };

const close = (a: number, b: number) => Math.abs(a - b) <= Math.max(0.005, 1e-9 * Math.abs(b));

function totalRows(table: Table): { row: number; grand: boolean }[] {
  const labels = columnsOf(table).filter((c) => c.column.physical === "string");
  const rows: { row: number; grand: boolean }[] = [];
  for (let r = 0; r < table.rows; r += 1) {
    const label = labels.map((c) => String(c.values[r] ?? "").trim()).find((v) => TOTAL_LABEL.test(v));
    if (label) rows.push({ row: r, grand: /grand/i.test(label) });
  }
  return rows;
}

/** For each total row, the rows it adds up: since the previous total, or everything for a grand total. */
function blocks(table: Table): { total: number; parts: number[] }[] {
  const totals = totalRows(table);
  const isTotal = new Set(totals.map((t) => t.row));
  let start = 0;
  return totals.map(({ row, grand }) => {
    const from = grand ? 0 : start;
    const parts = Array.from({ length: row - from }, (_, i) => from + i).filter((r) => !isTotal.has(r));
    if (!grand) start = row + 1;
    return { total: row, parts };
  });
}

function judge(ref: ColumnRef, total: number, parts: number[]): Verdict | null {
  const value = ref.values[total];
  const xs = parts.map((r) => ref.values[r]).filter((v): v is number => typeof v === "number");
  if (typeof value !== "number" || xs.length < 2) return null;
  const isRate = RATE_NAME.test(`${ref.column.id} ${ref.column.header}`) || ref.column.semantic === "percent";
  const [expected, other] = isRate ? [mean(xs), sum(xs)] : [sum(xs), mean(xs)];
  if (close(value, expected)) return null;
  if (close(value, other)) {
    const what = isRate ? "sums a rate (expected its average" : "averages an amount (expected its sum";
    return { kind: "wrong_aggregation", detail: `total ${what}, ${expected})` };
  }
  return isRate
    ? null
    : { kind: "mismatch", detail: `total ${value} ≠ sum of its ${xs.length} rows, ${expected}` };
}

function classify(table: Table): { hit: Hit; kind: Verdict["kind"] }[] {
  const numeric = columnsOf(table).filter((c) => c.column.physical === "number");
  return blocks(table).flatMap(({ total, parts }) =>
    numeric.flatMap((ref) => {
      const verdict = judge(ref, total, parts);
      return verdict ? [{ hit: hitAt(ref, total, verdict.detail), kind: verdict.kind }] : [];
    }),
  );
}

function totalsTool(
  name: "totals_tie_out" | "aggregation_mismatch",
  kind: Verdict["kind"],
  rule: string,
): Tool<{ table: string }> {
  return {
    name,
    family: "integrity",
    rule,
    args: tableArg,
    run(dataset, { table }) {
      const t = findTable(dataset, table);
      return output(
        classify(t).flatMap((c) => (c.kind === kind ? [c.hit] : [])),
        { totalRows: totalRows(t).length },
      );
    },
  };
}

export const totalsTieOut = totalsTool(
  "totals_tie_out",
  "mismatch",
  "a Total / Subtotal row whose amount ≠ the sum of the rows it covers (tolerance 0.005)",
);

export const aggregationMismatch = totalsTool(
  "aggregation_mismatch",
  "wrong_aggregation",
  "a total that sums a rate or averages an amount (matches the other aggregation instead)",
);
