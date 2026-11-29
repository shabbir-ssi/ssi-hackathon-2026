import { parseDate } from "../dataset/infer";
import { mean } from "../stats/basic";
import { fact, pct, round, type Pick } from "./columns";
import type { Fact } from "./types";

/**
 * Trend facts, computed by code. With a date column: the series by calendar month (rows, and the main
 * measure's total): first and last month, change, the latest month against the one before, peak, low and
 * direction. Without one there is no time axis, so the facts are patterns in file order and are labelled so.
 */
export interface Point {
  month: string;
  value: number;
}

/** Rows per month, or the measure's total per month, in calendar order. */
export function monthly(date: Pick, measure?: Pick): Point[] {
  const out = new Map<string, number>();
  date.values.forEach((v, r) => {
    const day = parseDate(v);
    if (!day) return;
    const x = measure ? measure.values[r] : 1;
    if (typeof x !== "number" || !Number.isFinite(x)) return;
    const month = day.slice(0, 7);
    out.set(month, (out.get(month) ?? 0) + x);
  });
  return [...out.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([month, value]) => ({ month, value }));
}

/** Least-squares slope over the months, as a share of the average month: under ±5% reads as flat. */
export function direction(points: readonly Point[]): string {
  if (points.length < 2) return "a single month, so no direction";
  const ys = points.map((p) => p.value);
  const avg = mean(ys);
  const xMean = (ys.length - 1) / 2;
  const num = ys.reduce((s, y, x) => s + (x - xMean) * (y - avg), 0);
  const den = ys.reduce((s, _y, x) => s + (x - xMean) ** 2, 0);
  const relative = avg === 0 ? 0 : ((num / den) * (ys.length - 1)) / Math.abs(avg);
  if (relative > 0.05) return "rising";
  return relative < -0.05 ? "falling" : "flat";
}

const extreme = (points: readonly Point[], pickHigh: boolean) =>
  points.reduce((best, p) => ((pickHigh ? p.value > best.value : p.value < best.value) ? p : best));

function changeFacts(key: string, what: string, points: readonly Point[]): Fact[] {
  const first = points[0];
  const last = points.at(-1);
  const prev = points.at(-2);
  if (!first || !last) return [];
  return [
    ...fact(`${key}.first`, `${what} in the first month`, round(first.value)),
    ...fact(`${key}.last`, `${what} in the last month`, round(last.value)),
    ...fact(
      `${key}.change_pct`,
      `percent change in ${what} from the first month to the last`,
      pct(last.value - first.value, first.value),
    ),
    ...(prev
      ? fact(
          `${key}.last_vs_prev_pct`,
          `percent change in ${what} from the month before the last to the last`,
          pct(last.value - prev.value, prev.value),
        )
      : []),
  ];
}

function seriesFacts(key: string, what: string, points: readonly Point[]): Fact[] {
  if (points.length === 0) return [];
  const peak = extreme(points, true);
  const low = extreme(points, false);
  return [
    ...changeFacts(key, what, points),
    ...fact(`${key}.peak_month`, `month with the highest ${what}`, peak.month),
    ...fact(`${key}.peak`, `highest monthly ${what}`, round(peak.value)),
    ...fact(`${key}.low_month`, `month with the lowest ${what}`, low.month),
    ...fact(`${key}.low`, `lowest monthly ${what}`, round(low.value)),
    ...fact(`${key}.avg_per_month`, `average ${what} per month`, round(mean(points.map((p) => p.value)))),
    ...fact(`${key}.direction`, `direction of ${what} over the months`, direction(points)),
  ];
}

/** Monthly trend facts on the date column, for row counts and the main measure's total. */
export function trendFacts(date: Pick, measure?: Pick): Fact[] {
  const rows = monthly(date);
  if (rows.length === 0) return [];
  const d = date.column.header;
  const first = rows[0]?.month ?? "";
  const last = rows.at(-1)?.month ?? "";
  return [
    ...fact("trend.date_column", "the date column the months come from", d),
    ...fact("trend.months", `calendar months with a ${d}`, rows.length),
    ...fact("trend.first_month", `first month with a ${d}`, first),
    ...fact("trend.last_month", `last month with a ${d}`, last),
    ...seriesFacts("trend.rows", "rows", rows),
    ...(measure
      ? seriesFacts(`trend.${measure.slug}`, `total ${measure.column.header}`, monthly(date, measure))
      : []),
  ];
}

/** No date column: the measure's average in the first and second half of the file, in row order. */
export function rowOrderFacts(measure: Pick): Fact[] {
  const half = Math.floor(measure.values.length / 2);
  const avg = (xs: readonly unknown[]) => {
    const ns = xs.filter((x): x is number => typeof x === "number" && Number.isFinite(x));
    return ns.length === 0 ? null : mean(ns);
  };
  const a = avg(measure.values.slice(0, half));
  const b = avg(measure.values.slice(half));
  if (a === null || b === null) return [];
  const key = `pattern.${measure.slug}`;
  const m = measure.column.header;
  return [
    ...fact(
      `${key}.first_half_mean`,
      `average ${m} in the first half of the rows (file order, not time)`,
      round(a),
    ),
    ...fact(
      `${key}.second_half_mean`,
      `average ${m} in the second half of the rows (file order, not time)`,
      round(b),
    ),
    ...fact(
      `${key}.half_change_pct`,
      `percent change in average ${m} from the first half of the rows to the second (file order, not time)`,
      pct(b - a, a),
    ),
  ];
}
