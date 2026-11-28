import { mad, median, quantile, quantileSorted } from "./basic";
import { skewness } from "./shape";

/** Outlier rules (spec §5.9.3). Each returns `applicable: false` with a reason instead of guessing. */
export type OutlierResult =
  | { applicable: true; method: string; threshold: string; flagged: number[]; scores?: number[] }
  | { applicable: false; method: string; reason: string };

const MIN_N = 10;

/** Mean absolute deviation from the median. */
const meanAd = (values: readonly number[], m: number) =>
  values.reduce((total, v) => total + Math.abs(v - m), 0) / values.length;

/** The modified z-score's scale: 0.6745 / MAD, or 1 / (1.253314 · MeanAD) when MAD is 0; 0 when both are. */
function zScale(values: readonly number[], m: number): number {
  const spread = mad(values);
  if (spread > 0) return 0.6745 / spread;
  const mean = meanAd(values, m);
  return mean > 0 ? 1 / (1.253314 * mean) : 0;
}

/**
 * Iglewicz–Hoaglin modified z-score: 0.6745 (x − median) / MAD, flag |M| > 3.5. When more than half the values
 * are equal (MAD = 0) it uses their MeanAD form, (x − median) / (1.253314 · MeanAD); all values equal: not run.
 */
export function modifiedZ(values: readonly number[]): OutlierResult {
  const method = "modified_z";
  if (values.length < MIN_N) return { applicable: false, method, reason: `needs at least ${MIN_N} values` };
  const m = median(values);
  const scale = zScale(values, m);
  if (scale === 0) return { applicable: false, method, reason: "every value is the same" };
  const scores = values.map((v) => scale * (v - m));
  const flagged = scores.flatMap((s, i) => (Math.abs(s) > 3.5 ? [i] : []));
  return { applicable: true, method, threshold: "|M| > 3.5", flagged, scores };
}

/** Tukey fences: outside Q1 − 1.5·IQR or Q3 + 1.5·IQR. */
export function tukeyFences(values: readonly number[]): OutlierResult {
  const method = "tukey_fences";
  if (values.length < MIN_N) return { applicable: false, method, reason: `needs at least ${MIN_N} values` };
  const q1 = quantile(values, 0.25);
  const q3 = quantile(values, 0.75);
  const low = q1 - 1.5 * (q3 - q1);
  const high = q3 + 1.5 * (q3 - q1);
  const flagged = values.flatMap((v, i) => (v < low || v > high ? [i] : []));
  return { applicable: true, method, threshold: `outside [${low}, ${high}]`, flagged };
}

/** Under this many distinct values a column is a scale or a category, not a measure with outliers. */
export const MIN_DISTINCT = 20;
const FAR_OUT = 3;

const SCALES: { method: string; fits: (skew: number, min: number) => boolean; to: (v: number) => number }[] =
  [
    { method: "fences on x", fits: (skew) => Math.abs(skew) <= 1, to: (v) => v },
    { method: "fences on log(x)", fits: (_skew, min) => min > 0, to: Math.log },
    { method: "fences on log(1 + x)", fits: (_skew, min) => min === 0, to: Math.log1p },
  ];

/** Far-out fences on a transformed scale: outside Q1 − 3·IQR or Q3 + 3·IQR. Scores are in IQRs past a fence. */
function farFences(values: readonly number[], method: string): OutlierResult {
  const sorted = Float64Array.from(values).sort();
  const q1 = quantileSorted(sorted, 0.25);
  const q3 = quantileSorted(sorted, 0.75);
  const iqr = q3 - q1;
  if (iqr === 0)
    return { applicable: false, method, reason: "IQR is 0 (more than half the values are equal)" };
  const low = q1 - FAR_OUT * iqr;
  const high = q3 + FAR_OUT * iqr;
  const scores = values.map((v) => (v < low ? (v - low) / iqr : v > high ? (v - high) / iqr : 0));
  const flagged = scores.flatMap((s, i) => (s !== 0 ? [i] : []));
  return { applicable: true, method, threshold: "outside Q1 − 3·IQR or Q3 + 3·IQR", flagged, scores };
}

/**
 * Outliers with the method picked from the column's shape (spec §5.9.3): |skewness| ≤ 1 → far-out fences on
 * x; skewed and all values > 0 → on log(x); skewed with zeros → on log(1 + x); otherwise the modified
 * z-score. Not run under 10 values or under 20 distinct values.
 */
export function shapeOutliers(values: readonly number[]): OutlierResult {
  const method = "outliers";
  if (values.length < MIN_N) return { applicable: false, method, reason: `needs at least ${MIN_N} values` };
  if (new Set(values).size < MIN_DISTINCT)
    return { applicable: false, method, reason: `fewer than ${MIN_DISTINCT} distinct values` };
  const skew = skewness(values);
  const min = values.reduce((least, v) => Math.min(least, v), Number.POSITIVE_INFINITY);
  const scale = SCALES.find((s) => s.fits(skew, min));
  return scale ? farFences(values.map(scale.to), scale.method) : modifiedZ(values);
}
