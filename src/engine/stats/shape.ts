import { mean, sum } from "./basic";

/**
 * Sample skewness: the adjusted Fisher–Pearson coefficient G1 = √(n(n − 1)) / (n − 2) · m3 / m2^1.5, the
 * one spreadsheets (SKEW) and pandas report. NaN under 3 values or when every value is the same.
 */
export function skewness(values: readonly number[]): number {
  const n = values.length;
  if (n < 3) return Number.NaN;
  const m = mean(values);
  const m2 = sum(values.map((v) => (v - m) ** 2)) / n;
  if (m2 === 0) return Number.NaN;
  const m3 = sum(values.map((v) => (v - m) ** 3)) / n;
  return (Math.sqrt(n * (n - 1)) / (n - 2)) * (m3 / m2 ** 1.5);
}
