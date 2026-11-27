import { median } from "./basic";
import { normalTwoSided } from "./distributions";

/** Trend and change-point methods for ordered series (spec §5.9.3). */

export type NotApplicable = { applicable: false; reason: string };

export type MannKendall = {
  applicable: true;
  s: number;
  z: number;
  p: number;
  n: number;
  direction: "up" | "down" | "none";
};

/** Calls `visit(i, j)` for every ordered pair i < j. */
function eachPair(n: number, visit: (i: number, j: number) => void): void {
  for (let i = 0; i < n - 1; i += 1) for (let j = i + 1; j < n; j += 1) visit(i, j);
}

/** Variance of the Mann-Kendall S statistic, corrected for tied values. */
function kendallVariance(series: readonly number[]): number {
  const n = series.length;
  const ties = new Map<number, number>();
  for (const v of series) ties.set(v, (ties.get(v) ?? 0) + 1);
  const tieTerm = [...ties.values()].reduce((acc, t) => acc + t * (t - 1) * (2 * t + 5), 0);
  return (n * (n - 1) * (2 * n + 5) - tieTerm) / 18;
}

/** Mann-Kendall test with tie-corrected variance; two-sided normal approximation. */
export function mannKendall(series: readonly number[]): MannKendall | NotApplicable {
  const n = series.length;
  if (n < 8) return { applicable: false, reason: "needs at least 8 points" };
  let s = 0;
  eachPair(n, (i, j) => (s += Math.sign((series[j] ?? 0) - (series[i] ?? 0))));
  const varS = kendallVariance(series);
  const z = s === 0 || varS === 0 ? 0 : (s - Math.sign(s)) / Math.sqrt(varS);
  const p = normalTwoSided(z);
  const direction = p >= 0.05 ? "none" : s > 0 ? "up" : "down";
  return { applicable: true, s, z, p, n, direction };
}

/** Theil–Sen estimator: median of pairwise slopes; intercept = median(y − slope·x). */
export function theilSen(
  y: readonly number[],
  x: readonly number[] = y.map((_, i) => i),
): { slope: number; intercept: number } {
  const slopes: number[] = [];
  eachPair(y.length, (i, j) => {
    const dx = (x[j] ?? 0) - (x[i] ?? 0);
    if (dx !== 0) slopes.push(((y[j] ?? 0) - (y[i] ?? 0)) / dx);
  });
  const slope = median(slopes);
  return { slope, intercept: median(y.map((v, i) => v - slope * (x[i] ?? 0))) };
}

export type Pettitt = { applicable: true; k: number; changeAfter: number; p: number };

/** Pettitt test for one change point; `changeAfter` is how many points come before the shift. */
export function pettitt(series: readonly number[]): Pettitt | NotApplicable {
  const n = series.length;
  if (n < 12) return { applicable: false, reason: "needs at least 12 points" };
  let best = 0;
  let at = 0;
  let u = 0;
  // U_t = U_{t−1} + Σ_j sgn(x_t − x_j); the change point is where |U_t| peaks.
  for (let t = 0; t < n - 1; t += 1) {
    for (let j = 0; j < n; j += 1) u += Math.sign((series[t] ?? 0) - (series[j] ?? 0));
    if (Math.abs(u) > best) {
      best = Math.abs(u);
      at = t + 1;
    }
  }
  const p = Math.min(1, 2 * Math.exp((-6 * best * best) / (n ** 3 + n ** 2)));
  return { applicable: true, k: best, changeAfter: at, p };
}
