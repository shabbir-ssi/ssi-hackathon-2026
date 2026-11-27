import { mad, median, quantile } from "./basic";

/** Outlier rules (spec §5.9.3). Each returns `applicable: false` with a reason instead of guessing. */
export type OutlierResult =
  | { applicable: true; method: string; threshold: string; flagged: number[]; scores?: number[] }
  | { applicable: false; method: string; reason: string };

const MIN_N = 10;

/** Iglewicz–Hoaglin modified z-score: 0.6745 (x − median) / MAD, flag |M| > 3.5. */
export function modifiedZ(values: readonly number[]): OutlierResult {
  const method = "modified_z";
  if (values.length < MIN_N) return { applicable: false, method, reason: `needs at least ${MIN_N} values` };
  const m = median(values);
  const spread = mad(values);
  if (spread === 0)
    return { applicable: false, method, reason: "MAD is 0 (more than half the values are equal)" };
  const scores = values.map((v) => (0.6745 * (v - m)) / spread);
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
