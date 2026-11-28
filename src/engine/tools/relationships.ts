import { z } from "zod";
import type { Cell, Table } from "../dataset/types";
import { ksUniform } from "../stats/inference";
import { columnArg, columnHit, findColumn, findTable, pairArg, pairHit, type ColumnRef } from "./table";
import { notApplicable, output, type Tool } from "./types";
import { codesOf, numbersOf, numericView, pairSpearman, shapeOf } from "./views";

/**
 * Relationship tools (spec §5.9.8), run on every file: what one column says about another. Thresholds are
 * the catalogue's; each tool states when it cannot judge instead of guessing.
 */

const MIN_ROWS = 10;
const DEPENDENCY_VALUES = { min: 2, max: 50 };

/** Whether every value of `a` goes with exactly one value of `b`, and the reverse. */
function oneToOne(a: readonly Cell[], b: readonly Cell[]): boolean {
  const forward = new Map<Cell, Cell>();
  const backward = new Map<Cell, Cell>();
  for (let r = 0; r < a.length; r += 1) {
    const x = a[r] ?? null;
    const y = b[r] ?? null;
    if (forward.has(x) ? forward.get(x) !== y : backward.has(y)) return false;
    forward.set(x, y);
    backward.set(y, x);
  }
  return true;
}

export const functionalDependency: Tool<z.infer<typeof pairArg>> = {
  name: "functional_dependency",
  family: "integrity",
  rule: "two columns that carry the same information: both have 2–50 distinct values and map one-to-one in every row (needs 10 rows)",
  args: pairArg,
  run(dataset, args) {
    const t = findTable(dataset, args.table);
    const a = findColumn(t, args.a);
    const b = findColumn(t, args.b);
    const counts = [shapeOf(a.values).distinct, shapeOf(b.values).distinct];
    if (t.rows < MIN_ROWS) return notApplicable(`needs at least ${MIN_ROWS} rows`);
    if (counts.some((n) => n < DEPENDENCY_VALUES.min || n > DEPENDENCY_VALUES.max))
      return notApplicable("both columns need 2–50 distinct values");
    const hits = oneToOne(a.values, b.values)
      ? [pairHit(a, b, `${a.column.header} and ${b.column.header} carry the same information`)]
      : [];
    return output(hits, { distinctA: counts[0] ?? 0, distinctB: counts[1] ?? 0 });
  },
};

const X_MIN_DISTINCT = 10;
const Y_VALUES = { min: 2, max: 10 };
const Y_MIN_ROWS = 20;

export type CutPoints = { ok: true; cuts: number[]; groups: Cell[] } | { ok: false; reason: string };

interface Range {
  label: Cell;
  n: number;
  min: number;
  max: number;
}

/** The range of x inside each group of y, over the rows where x is a number and y is filled. */
function rangesByGroup(x: readonly Cell[], y: readonly Cell[]): Range[] {
  const xs = numericView(x).values;
  const { codes, labels } = codesOf(y);
  const ranges: Range[] = labels.map((label) => ({
    label,
    n: 0,
    min: Number.POSITIVE_INFINITY,
    max: Number.NEGATIVE_INFINITY,
  }));
  for (let r = 0; r < xs.length; r += 1) {
    const v = xs[r] ?? Number.NaN;
    const range = ranges[codes[r] ?? -1];
    if (!range || Number.isNaN(v)) continue;
    range.n += 1;
    range.min = Math.min(range.min, v);
    range.max = Math.max(range.max, v);
  }
  return ranges.filter((range) => range.n > 0);
}

/**
 * Whether y is fully decided by cut points on x: x has ≥ 10 distinct values, y has 2–10 values with ≥ 20
 * rows each, and the x ranges of the y groups do not overlap. The cuts are where each higher group starts.
 */
export function cutPoints(x: readonly Cell[], y: readonly Cell[]): CutPoints {
  if (shapeOf(x).distinct < X_MIN_DISTINCT)
    return { ok: false, reason: `the numeric column needs at least ${X_MIN_DISTINCT} distinct values` };
  const ranges = rangesByGroup(x, y).sort((a, b) => a.min - b.min);
  if (ranges.length < Y_VALUES.min || ranges.length > Y_VALUES.max)
    return { ok: false, reason: "the category needs 2–10 values" };
  if (ranges.some((range) => range.n < Y_MIN_ROWS))
    return { ok: false, reason: `every category value needs at least ${Y_MIN_ROWS} rows` };
  const apart = ranges.every((range, i) => i === 0 || (ranges[i - 1]?.max ?? 0) < range.min);
  return {
    ok: true,
    cuts: apart ? ranges.slice(1).map((range) => range.min) : [],
    groups: ranges.map((r) => r.label),
  };
}

const thresholdArgs = z.strictObject({
  table: z.string().min(1),
  x: z.string().min(1),
  y: z.string().min(1),
});

export const thresholdDependency: Tool<z.infer<typeof thresholdArgs>> = {
  name: "threshold_dependency",
  family: "integrity",
  rule: "a category fully decided by cut points on a numeric column: x has ≥ 10 distinct values, y has 2–10 values with ≥ 20 rows each, and the x ranges of the y groups do not overlap",
  args: thresholdArgs,
  run(dataset, args) {
    const t = findTable(dataset, args.table);
    const x = findColumn(t, args.x);
    const y = findColumn(t, args.y);
    const result = cutPoints(x.values, y.values);
    if (!result.ok) return notApplicable(result.reason);
    const hits =
      result.cuts.length > 0
        ? [
            pairHit(
              x,
              y,
              `${y.column.header} is fully decided by ${x.column.header} (cut at ${result.cuts.join(", ")})`,
            ),
          ]
        : [];
    return output(hits, Object.fromEntries(result.cuts.map((cut, i) => [`cut_${i + 1}`, cut])));
  },
};

const NOISE = { rows: 300, distinct: 20, rho: 0.1, p: 0.05 };
const noiseArgs = columnArg.extend({ among: z.array(z.string().min(1)).max(60).optional() });

/** A column whose numbers only rise or only fall down the file is a sequence, not a measure. */
function inRowOrder(values: Float64Array): boolean {
  let up = true;
  let down = true;
  let last = Number.NaN;
  for (const v of values) {
    if (Number.isNaN(v)) continue;
    if (v <= last) up = false;
    if (v >= last) down = false;
    last = v;
  }
  return up || down;
}

/** The other numeric columns a noise candidate is compared with. */
function others(t: Table, ref: ColumnRef, among?: string[]): ColumnRef[] {
  const pool = among
    ? among.map((id) => findColumn(t, id))
    : t.columns.flatMap((c) => (c.physical === "number" ? [findColumn(t, c.id)] : []));
  return pool.filter((o) => o.index !== ref.index && shapeOf(o.values).distinct > 1);
}

function maxAbsRho(ref: ColumnRef, pool: ColumnRef[]): number {
  return pool.reduce((most, o) => {
    const rho = Math.abs(pairSpearman(ref.values, o.values).rho);
    return Number.isNaN(rho) ? most : Math.max(most, rho);
  }, 0);
}

export const noiseColumn: Tool<z.infer<typeof noiseArgs>> = {
  name: "noise_column",
  family: "statistics",
  rule: "a numeric column unrelated to everything else and spread evenly: ≥ 300 rows, ≥ 20 distinct values, max |Spearman ρ| < 0.10 against every other numeric column, and a KS test against a uniform spread with p > 0.05",
  args: noiseArgs,
  run(dataset, { among, ...args }) {
    const t = findTable(dataset, args.table);
    const ref = findColumn(t, args.column);
    const view = numericView(ref.values);
    if (view.n < NOISE.rows) return notApplicable(`needs at least ${NOISE.rows} numeric rows`);
    if (shapeOf(ref.values).distinct < NOISE.distinct)
      return notApplicable(`fewer than ${NOISE.distinct} distinct values`);
    if (inRowOrder(view.values))
      return notApplicable("the values run in row order: a sequence, not a measure");
    const pool = others(t, ref, among);
    if (pool.length === 0) return notApplicable("no other numeric column to compare with");
    const ks = ksUniform(numbersOf(ref.values));
    if (!ks.applicable) return notApplicable(ks.reason);
    // The correlations are only needed once the spread is even: most columns stop here.
    const rho = ks.p > NOISE.p ? maxAbsRho(ref, pool) : null;
    const hits =
      rho !== null && rho < NOISE.rho
        ? [columnHit(ref, "unrelated to every other numeric column and spread evenly across its range")]
        : [];
    return output(hits, { n: view.n, ksD: ks.d, ksP: ks.p, maxAbsRho: rho, compared: pool.length });
  },
};

const COLLINEAR = 0.9;

export const collinearPair: Tool<z.infer<typeof pairArg>> = {
  name: "collinear_pair",
  family: "statistics",
  rule: "two numeric columns that are near-interchangeable: |Spearman ρ| ≥ 0.90 (needs 10 rows with both)",
  args: pairArg,
  run(dataset, args) {
    const t = findTable(dataset, args.table);
    const a = findColumn(t, args.a);
    const b = findColumn(t, args.b);
    const { rho, n } = pairSpearman(a.values, b.values);
    if (n < MIN_ROWS) return notApplicable(`needs at least ${MIN_ROWS} rows with a number in both columns`);
    if (Number.isNaN(rho)) return notApplicable("one of the columns holds a single value");
    const hits =
      Math.abs(rho) >= COLLINEAR
        ? [pairHit(a, b, `ρ = ${rho.toFixed(3)}: the two columns are near-interchangeable`)]
        : [];
    return output(hits, { rho, n });
  },
};
