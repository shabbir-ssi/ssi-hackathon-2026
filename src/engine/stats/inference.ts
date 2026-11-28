import { chiSquareUpper } from "./distributions";
import type { NotApplicable } from "./trend";

/** Tests and intervals for the discovery tools (spec §5.9.3): KS against a uniform spread, chi-square, Wilson. */

/** Upper tail of the Kolmogorov distribution: Q(λ) = 2 Σ (−1)^(j−1) exp(−2 j² λ²). */
export function kolmogorovQ(lambda: number): number {
  if (lambda < 0.2) return 1;
  let total = 0;
  for (let j = 1; j <= 100; j += 1) {
    const term = Math.exp(-2 * j * j * lambda * lambda);
    total += j % 2 === 1 ? term : -term;
    if (term < 1e-17) break;
  }
  return Math.min(1, Math.max(0, 2 * total));
}

export type KsResult = { applicable: true; d: number; p: number; n: number };

/**
 * One-sample Kolmogorov–Smirnov test against Uniform(min, max) of the sample. D is the largest gap between
 * the sample's cumulative share and the straight line from min to max; the p-value is the Kolmogorov tail
 * at (√n + 0.12 + 0.11 / √n) · D (Stephens' small-sample correction).
 */
export function ksUniform(values: readonly number[]): KsResult | NotApplicable {
  const n = values.length;
  const sorted = Float64Array.from(values).sort();
  const min = sorted[0] ?? Number.NaN;
  const span = (sorted[n - 1] ?? Number.NaN) - min;
  if (n < 2 || !(span > 0)) return { applicable: false, reason: "needs at least two different values" };
  let d = 0;
  for (let i = 0; i < n; i += 1) {
    const f = ((sorted[i] ?? min) - min) / span;
    d = Math.max(d, (i + 1) / n - f, f - i / n);
  }
  const root = Math.sqrt(n);
  return { applicable: true, d, p: kolmogorovQ((root + 0.12 + 0.11 / root) * d), n };
}

export type ChiSquareResult = { applicable: true; statistic: number; df: number; p: number; n: number };

const total = (xs: readonly number[]) => xs.reduce((acc, x) => acc + x, 0);

/** Pearson chi-square test of independence for an r × c table of counts (empty rows and columns dropped). */
export function chiSquare(table: readonly (readonly number[])[]): ChiSquareResult | NotApplicable {
  const rows = table.filter((row) => total(row) > 0);
  const width = Math.max(0, ...rows.map((row) => row.length));
  const columns = Array.from({ length: width }, (_, c) => c).filter(
    (c) => total(rows.map((row) => row[c] ?? 0)) > 0,
  );
  if (rows.length < 2 || columns.length < 2)
    return { applicable: false, reason: "needs at least two rows and two columns with counts" };
  const rowTotals = rows.map((row) => total(columns.map((c) => row[c] ?? 0)));
  const columnTotals = columns.map((c) => total(rows.map((row) => row[c] ?? 0)));
  const n = total(rowTotals);
  let statistic = 0;
  rows.forEach((row, r) => {
    columns.forEach((c, k) => {
      const expected = ((rowTotals[r] ?? 0) * (columnTotals[k] ?? 0)) / n;
      statistic += ((row[c] ?? 0) - expected) ** 2 / expected;
    });
  });
  const df = (rows.length - 1) * (columns.length - 1);
  return { applicable: true, statistic, df, p: chiSquareUpper(statistic, df), n };
}

/** The 97.5th percentile of the standard normal: the z of a 95% interval. */
export const Z_95 = 1.959963984540054;

/** Wilson score interval for a share (95% by default); [0, 1] when there are no trials. */
export function wilson(successes: number, n: number, z = Z_95): { low: number; high: number } {
  if (n <= 0) return { low: 0, high: 1 };
  const share = successes / n;
  const z2 = z * z;
  const centre = share + z2 / (2 * n);
  const half = z * Math.sqrt((share * (1 - share)) / n + z2 / (4 * n * n));
  const scale = 1 + z2 / n;
  return { low: Math.max(0, (centre - half) / scale), high: Math.min(1, (centre + half) / scale) };
}
