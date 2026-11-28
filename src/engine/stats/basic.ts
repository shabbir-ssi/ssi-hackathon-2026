import type { Cell } from "../dataset/types";

/** Descriptive statistics, written for accuracy (compensated sums, two-pass variance). */

export function numbers(values: readonly Cell[]): number[] {
  return values.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
}

/** Neumaier-compensated sum: stays accurate for large or badly scaled inputs. */
export function sum(values: readonly number[]): number {
  let total = 0;
  let compensation = 0;
  for (const v of values) {
    const t = total + v;
    compensation += Math.abs(total) >= Math.abs(v) ? total - t + v : v - t + total;
    total = t;
  }
  return total + compensation;
}

export function mean(values: readonly number[]): number {
  if (values.length === 0) return Number.NaN;
  const first = sum(values) / values.length;
  // Second pass corrects the rounding left in the first estimate.
  return first + sum(values.map((v) => v - first)) / values.length;
}

/** Sample variance (n − 1), two-pass. */
export function variance(values: readonly number[]): number {
  if (values.length < 2) return Number.NaN;
  const m = mean(values);
  return sum(values.map((v) => (v - m) ** 2)) / (values.length - 1);
}

export function sd(values: readonly number[]): number {
  return Math.sqrt(variance(values));
}

/** Ascending copy; a typed array sorts numbers natively, far faster than a comparator on a long column. */
const ascending = (values: readonly number[]) => Float64Array.from(values).sort();

/** Quantile of values already sorted ascending, by linear interpolation (R type 7, the common default). */
export function quantileSorted(sorted: ArrayLike<number>, q: number): number {
  if (sorted.length === 0) return Number.NaN;
  const position = (sorted.length - 1) * q;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  const low = sorted[lower] ?? Number.NaN;
  return low + ((sorted[upper] ?? low) - low) * (position - lower);
}

export function quantile(values: readonly number[], q: number): number {
  return quantileSorted(ascending(values), q);
}

export function median(values: readonly number[]): number {
  return quantile(values, 0.5);
}

/** Median absolute deviation (unscaled). */
export function mad(values: readonly number[]): number {
  const m = median(values);
  return median(values.map((v) => Math.abs(v - m)));
}

/** Lag-1 sample autocorrelation, as NIST StRD defines it. */
export function autocorrelation1(values: readonly number[]): number {
  const m = mean(values);
  const centred = values.map((v) => v - m);
  const lagged = centred.slice(1).map((v, i) => v * (centred[i] ?? 0));
  return sum(lagged) / sum(centred.map((v) => v * v));
}

/** Ranks from 1, ties sharing their average rank. */
export function ranks(values: readonly number[]): number[] {
  const order = values.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0]);
  const result = new Array<number>(values.length);
  for (let i = 0; i < order.length;) {
    let j = i;
    while (j + 1 < order.length && order[j + 1]?.[0] === order[i]?.[0]) j += 1;
    const rank = (i + j) / 2 + 1;
    for (let k = i; k <= j; k += 1) result[order[k]?.[1] ?? 0] = rank;
    i = j + 1;
  }
  return result;
}
