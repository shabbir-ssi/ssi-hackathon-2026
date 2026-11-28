import { tTwoSided } from "./distributions";

/**
 * Spearman's ρ for many column pairs of one table. Each column is sorted once; a pair then costs one pass
 * over the rows instead of two sorts, which is what keeps every-pair checks fast on 100,000 rows. The
 * result equals `spearman` on the rows where both columns hold a number.
 */
export interface Ranked {
  /** One entry per row; NaN where the cell is not a number. */
  values: Float64Array;
  /** Rows holding a number, sorted by value. */
  order: Uint32Array;
  /** Centred ranks over every row and their sum of squares; only when every row holds a number. */
  full?: { centred: Float64Array; ss: number };
}

export interface RankCorrelation {
  rho: number;
  p: number;
  n: number;
}

/** Average ranks (from 1) for the first `m` of `rows`, which must already be sorted by value. */
function averageRanks(values: Float64Array, rows: Uint32Array, m: number): Float64Array {
  const out = new Float64Array(values.length);
  for (let i = 0; i < m;) {
    let j = i;
    const v = values[rows[i] ?? 0];
    while (j + 1 < m && values[rows[j + 1] ?? 0] === v) j += 1;
    const rank = (i + j) / 2 + 1;
    for (let k = i; k <= j; k += 1) out[rows[k] ?? 0] = rank;
    i = j + 1;
  }
  return out;
}

/** Subtracts the mean rank in place and returns the sum of squares. */
function centre(ranks: Float64Array, rows: Uint32Array, m: number): number {
  const mid = (m + 1) / 2;
  let ss = 0;
  for (let k = 0; k < m; k += 1) {
    const r = rows[k] ?? 0;
    const c = (ranks[r] ?? 0) - mid;
    ranks[r] = c;
    ss += c * c;
  }
  return ss;
}

/** First position in ascending `sorted` holding a value ≥ v. */
function lowerBound(sorted: Float64Array, v: number): number {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if ((sorted[mid] ?? 0) < v) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * Rows holding a number, sorted by value (ties in row order). The values are sorted natively and each row
 * is then dropped into its slot, which avoids a comparator call per comparison on a long column.
 */
function sortedRows(values: Float64Array): Uint32Array {
  const sorted = values.filter((v) => Number.isFinite(v)).sort();
  const taken = new Uint32Array(sorted.length);
  const order = new Uint32Array(sorted.length);
  values.forEach((v, r) => {
    if (!Number.isFinite(v)) return;
    const first = lowerBound(sorted, v);
    order[first + (taken[first] ?? 0)] = r;
    taken[first] = (taken[first] ?? 0) + 1;
  });
  return order;
}

export function rankColumn(values: Float64Array): Ranked {
  const order = sortedRows(values);
  if (order.length !== values.length) return { values, order };
  const centred = averageRanks(values, order, order.length);
  return { values, order, full: { centred, ss: centre(centred, order, order.length) } };
}

interface Within {
  centred: Float64Array;
  rows: Uint32Array;
  m: number;
  ss: number;
}

/** Centred ranks of one column over the rows where the other column also holds a number. */
function ranksWithin(column: Ranked, other: Float64Array): Within {
  const rows = new Uint32Array(column.order.length);
  let m = 0;
  for (const r of column.order) {
    if (Number.isFinite(other[r])) {
      rows[m] = r;
      m += 1;
    }
  }
  const centred = averageRanks(column.values, rows, m);
  return { centred, rows, m, ss: centre(centred, rows, m) };
}

function correlation(dot: number, ss: number, n: number): RankCorrelation {
  const rho = dot / Math.sqrt(ss);
  if (n < 4 || Math.abs(rho) >= 1) return { rho, p: Math.abs(rho) >= 1 ? 0 : 1, n };
  return { rho, p: tTwoSided(rho * Math.sqrt((n - 2) / (1 - rho * rho)), n - 2), n };
}

function dotProduct(a: Float64Array, b: Float64Array, rows: Uint32Array, m: number): number {
  let dot = 0;
  for (let k = 0; k < m; k += 1) {
    const r = rows[k] ?? 0;
    dot += (a[r] ?? 0) * (b[r] ?? 0);
  }
  return dot;
}

export function spearmanRanked(a: Ranked, b: Ranked): RankCorrelation {
  if (a.full && b.full) {
    const dot = dotProduct(a.full.centred, b.full.centred, a.order, a.order.length);
    return correlation(dot, a.full.ss * b.full.ss, a.order.length);
  }
  const ra = ranksWithin(a, b.values);
  const rb = ranksWithin(b, a.values);
  return correlation(dotProduct(ra.centred, rb.centred, ra.rows, ra.m), ra.ss * rb.ss, ra.m);
}
