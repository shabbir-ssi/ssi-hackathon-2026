import { RefusedError } from "@/lib/errors";
import type { Cell } from "../dataset/types";
import { mean, median, sum } from "../stats/basic";
import type { Measure } from "./definition";

/**
 * Additivity (Kimball): additive measures sum across every dimension; semi-additive ones (balances,
 * headcount) sum across everything except time, where they take the period-end value or the average;
 * non-additive ones (rates, prices) never sum and are rebuilt from parts instead.
 */

const AGGREGATE: Record<Measure["agg"], (xs: number[]) => number | null> = {
  sum: (xs) => sum(xs),
  count: (xs) => xs.length,
  count_distinct: (xs) => new Set(xs).size,
  avg: (xs) => (xs.length ? mean(xs) : null),
  median: (xs) => (xs.length ? median(xs) : null),
  min: (xs) => (xs.length ? Math.min(...xs) : null),
  max: (xs) => (xs.length ? Math.max(...xs) : null),
};

/**
 * Aggregates one measure over raw cells: count counts non-empty cells and count_distinct their distinct values
 * (of any type); the rest use numbers only. A distinct count never adds up across groups: it is non-additive.
 */
export function aggregate(measure: Pick<Measure, "agg">, cells: readonly Cell[]): number | null {
  const filled = () => cells.filter((c) => c !== null && c !== "");
  if (measure.agg === "count") return filled().length;
  if (measure.agg === "count_distinct") return new Set(filled().map((c) => JSON.stringify(c))).size;
  const xs = cells.filter((c): c is number => typeof c === "number" && Number.isFinite(c));
  return AGGREGATE[measure.agg](xs);
}

export interface PeriodValue {
  period: string;
  value: number | null;
}

/**
 * Rolls a measure up across time periods (AC-8). Semi-additive measures use their declared rollup; summing
 * them across time is refused, because 12 months of headcount is not the year's headcount.
 */
export function rollupAcrossTime(
  measure: Measure,
  periods: readonly PeriodValue[],
  requested?: "sum",
): number | null {
  if (measure.additivity === "semi_additive") {
    if (requested === "sum") {
      throw new RefusedError(`${measure.name} is semi-additive: it cannot be summed across time`, {
        measure: measure.name,
        use: measure.semiAdditiveRollup,
      });
    }
    const ordered = [...periods]
      .filter((p) => p.value !== null)
      .sort((a, b) => (a.period < b.period ? -1 : 1));
    if (ordered.length === 0) return null;
    if (measure.semiAdditiveRollup === "average") return mean(ordered.map((p) => p.value ?? 0));
    return ordered.at(-1)?.value ?? null;
  }
  if (measure.additivity === "non_additive") {
    throw new RefusedError(`${measure.name} is non-additive: recompute it from its parts instead`);
  }
  return sum(periods.map((p) => p.value ?? 0));
}
