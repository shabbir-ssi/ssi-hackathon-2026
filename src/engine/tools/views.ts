import type { Cell } from "../dataset/types";
import { rankColumn, spearmanRanked, type RankCorrelation, type Ranked } from "../stats/rank-correlation";

/**
 * Per-column summaries the every-column and every-pair tools share, computed once per column and kept for
 * as long as the dataset is in memory (keyed by the column's value array, which is never changed after
 * parsing). This is what lets thousands of pair calls on a wide file each cost one pass over the rows.
 */

export interface Shape {
  /** Non-empty cells. */
  present: number;
  /** Distinct non-empty values. */
  distinct: number;
  top: Cell;
  topCount: number;
  /** Rows of the least common value. */
  leastCount: number;
}

const SHAPES = new WeakMap<readonly Cell[], Shape>();

export function shapeOf(values: readonly Cell[]): Shape {
  const cached = SHAPES.get(values);
  if (cached) return cached;
  const counts = new Map<Cell, number>();
  for (const v of values) if (v !== null) counts.set(v, (counts.get(v) ?? 0) + 1);
  let top: Cell = null;
  let topCount = 0;
  let leastCount = counts.size === 0 ? 0 : Number.POSITIVE_INFINITY;
  let present = 0;
  for (const [value, count] of counts) {
    present += count;
    leastCount = Math.min(leastCount, count);
    if (count > topCount) [top, topCount] = [value, count];
  }
  const shape = { present, distinct: counts.size, top, topCount, leastCount };
  SHAPES.set(values, shape);
  return shape;
}

export interface NumericView {
  /** One entry per row; NaN where the cell is not a finite number. */
  values: Float64Array;
  /** Rows holding a number. */
  n: number;
  min: number;
  max: number;
}

const NUMERIC = new WeakMap<readonly Cell[], NumericView>();

export function numericView(values: readonly Cell[]): NumericView {
  const cached = NUMERIC.get(values);
  if (cached) return cached;
  const out = new Float64Array(values.length).fill(Number.NaN);
  let n = 0;
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  values.forEach((v, r) => {
    if (typeof v !== "number" || !Number.isFinite(v)) return;
    out[r] = v;
    n += 1;
    min = Math.min(min, v);
    max = Math.max(max, v);
  });
  const view = { values: out, n, min, max };
  NUMERIC.set(values, view);
  return view;
}

/** The column's numbers in row order (non-numbers left out). */
export function numbersOf(values: readonly Cell[]): number[] {
  return Array.from(numericView(values).values).filter((v) => !Number.isNaN(v));
}

const RANKED = new WeakMap<readonly Cell[], Ranked>();

function rankedOf(values: readonly Cell[]): Ranked {
  const cached = RANKED.get(values) ?? rankColumn(numericView(values).values);
  RANKED.set(values, cached);
  return cached;
}

const PAIRS = new WeakMap<readonly Cell[], WeakMap<readonly Cell[], RankCorrelation>>();

/** Spearman's ρ over the rows where both columns hold a number; computed once per pair. */
export function pairSpearman(a: readonly Cell[], b: readonly Cell[]): RankCorrelation {
  const cached = PAIRS.get(a)?.get(b);
  if (cached) return cached;
  const result = spearmanRanked(rankedOf(a), rankedOf(b));
  for (const [x, y] of [
    [a, b],
    [b, a],
  ] as const) {
    const inner = PAIRS.get(x) ?? new WeakMap<readonly Cell[], RankCorrelation>();
    inner.set(y, result);
    PAIRS.set(x, inner);
  }
  return result;
}

export interface Codes {
  /** Group number per row; −1 where the cell is empty. */
  codes: Int32Array;
  labels: Cell[];
}

const CODES = new WeakMap<readonly Cell[], Codes>();

/** A column's values as small integers, for grouping rows without a lookup per cell. */
export function codesOf(values: readonly Cell[]): Codes {
  const cached = CODES.get(values);
  if (cached) return cached;
  const index = new Map<Cell, number>();
  const codes = new Int32Array(values.length).fill(-1);
  values.forEach((v, r) => {
    if (v === null) return;
    const code = index.get(v) ?? index.size;
    index.set(v, code);
    codes[r] = code;
  });
  const result = { codes, labels: [...index.keys()] };
  CODES.set(values, result);
  return result;
}
