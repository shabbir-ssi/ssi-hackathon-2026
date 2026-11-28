import { z } from "zod";
import type { Cell, Table } from "../dataset/types";
import { bhAdjust } from "../stats/correlation";
import { chiSquare, wilson } from "../stats/inference";
import { MIN_GROUP } from "./hr";
import { cutPoints } from "./relationships";
import { columnHit, findColumn, findTable, tableArg, type ColumnRef } from "./table";
import { notApplicable, output, type Tool, type ToolOutput } from "./types";
import { codesOf, shapeOf } from "./views";

/**
 * Outcome tools (spec §5.9.8): run once a two-value outcome column is confirmed. Rates are associations,
 * never causes; a significant difference on a protected column is a screening flag for review.
 */

const RARE_SHARE = 0.2;
const TESTED_ROWS = 30;
const MAX_GROUPS = 20;
const Q = 0.05;
const FILLED_SHARE = 0.95;

const scalar = z.union([z.string(), z.number(), z.boolean()]);
const outcomeArg = tableArg.extend({ outcome: z.string().min(1) });

interface Outcome {
  ref: ColumnRef;
  /** The two values, rarer first (ties broken by text order). */
  values: [Cell, Cell];
  counts: [number, number];
}

/** The outcome column as two values, or the reason it cannot be one. */
function readOutcome(t: Table, id: string): Outcome | string {
  const ref = findColumn(t, id);
  const { codes, labels } = codesOf(ref.values);
  if (labels.length !== 2) return "the outcome column needs exactly two values";
  const sides = labels.map((value, code) => ({ value, n: codes.filter((c) => c === code).length }));
  const [rarer, other] = sides.sort((x, y) => x.n - y.n || (String(x.value) < String(y.value) ? -1 : 1));
  if (!rarer || !other) return "the outcome column needs exactly two values";
  return { ref, values: [rarer.value, other.value], counts: [rarer.n, other.n] };
}

function withOutcome(t: Table, id: string, run: (outcome: Outcome) => ToolOutput): ToolOutput {
  const outcome = readOutcome(t, id);
  return typeof outcome === "string" ? notApplicable(outcome) : run(outcome);
}

export const classBalance: Tool<z.infer<typeof outcomeArg>> = {
  name: "class_balance",
  family: "statistics",
  rule: "a two-value outcome whose rarer value is under 20% of rows",
  args: outcomeArg,
  run(dataset, args) {
    return withOutcome(findTable(dataset, args.table), args.outcome, ({ ref, values, counts }) => {
      const share = counts[0] / (counts[0] + counts[1]);
      const hits =
        share < RARE_SHARE
          ? [columnHit(ref, `the rarer value "${String(values[0])}" is under 20% of rows`)]
          : [];
      return output(hits, { rarer: String(values[0]), share, n: counts[0] + counts[1] });
    });
  },
};

export interface RateGroup {
  value: string;
  n: number;
  rate: number;
  low: number;
  high: number;
}

export interface RateBreakdown {
  by: string;
  /** Chi-square p-value over the groups of ≥ 30 rows; null when fewer than two such groups. */
  p: number | null;
  /** Benjamini–Hochberg adjusted p-value across the tested columns. */
  q: number | null;
  /** Every group of ≥ 5 rows, in text order, with its Wilson 95% interval. */
  groups: RateGroup[];
  /** Groups under 5 rows, hidden. */
  hidden: number;
}

interface Tally {
  value: string;
  n: number;
  positive: number;
}

function tally(by: readonly Cell[], outcome: readonly Cell[], positive: Cell): Tally[] {
  const { codes, labels } = codesOf(by);
  const groups: Tally[] = labels.map((value) => ({ value: String(value), n: 0, positive: 0 }));
  codes.forEach((code, r) => {
    const group = groups[code];
    const result = outcome[r] ?? null;
    if (!group || result === null) return;
    group.n += 1;
    if (result === positive) group.positive += 1;
  });
  return groups.sort((a, b) => (a.value < b.value ? -1 : 1));
}

function breakdown(by: ColumnRef, outcome: readonly Cell[], positive: Cell): RateBreakdown {
  const all = shapeOf(by.values).distinct > MAX_GROUPS ? [] : tally(by.values, outcome, positive);
  const tested = all.filter((g) => g.n >= TESTED_ROWS);
  const test = chiSquare(tested.map((g) => [g.positive, g.n - g.positive]));
  const shown = all.filter((g) => g.n >= MIN_GROUP);
  return {
    by: by.column.id,
    p: test.applicable ? test.p : null,
    q: null,
    groups: shown.map((g) => ({
      value: g.value,
      n: g.n,
      rate: g.positive / g.n,
      ...wilson(g.positive, g.n),
    })),
    hidden: all.length - shown.length,
  };
}

export interface RateSpec {
  outcome: string;
  positive: Cell;
  columns: string[];
}

/**
 * The outcome rate for every group of each category column (2–20 values), with a chi-square test per
 * column over its groups of ≥ 30 rows, corrected together by Benjamini–Hochberg. Groups under 5 are hidden.
 */
export function rateBreakdowns(t: Table, spec: RateSpec): RateBreakdown[] {
  const outcome = findColumn(t, spec.outcome).values;
  const raw = spec.columns.map((id) => breakdown(findColumn(t, id), outcome, spec.positive));
  const tested = raw.flatMap((b, i) => (b.p === null ? [] : [{ i, p: b.p }]));
  const adjusted = bhAdjust(tested.map((x) => x.p));
  const q = new Map(tested.map((x, k) => [x.i, adjusted[k] ?? null]));
  return raw.map((b, i) => ({ ...b, q: q.get(i) ?? null }));
}

const ratesArgs = outcomeArg.extend({
  positive: scalar.optional(),
  columns: z.array(z.string().min(1)).min(1).max(60),
  protected: z.array(z.string().min(1)).max(60).optional(),
});

const PROTECTED_NOTE =
  "; a protected attribute: a screening flag for review, not a finding of discrimination";

function rateMeasures(b: RateBreakdown): [string, number | null][] {
  return [
    [`p_${b.by}`, b.p],
    [`q_${b.by}`, b.q],
    [`hidden_${b.by}`, b.hidden],
    ...b.groups.flatMap((g): [string, number][] => [
      [`n_${b.by}=${g.value}`, g.n],
      [`rate_${b.by}=${g.value}`, g.rate],
      [`low_${b.by}=${g.value}`, g.low],
      [`high_${b.by}=${g.value}`, g.high],
    ]),
  ];
}

export const groupRates: Tool<z.infer<typeof ratesArgs>> = {
  name: "group_rates",
  family: "statistics",
  rule: "outcome rate per group of each category column with a Wilson 95% interval; a chi-square test per column over groups of ≥ 30 rows, corrected together by Benjamini–Hochberg at 0.05; groups under 5 hidden; an association, never a cause",
  args: ratesArgs,
  run(dataset, args) {
    const t = findTable(dataset, args.table);
    return withOutcome(t, args.outcome, ({ values }) => {
      const positive = args.positive ?? values[0];
      const breakdowns = rateBreakdowns(t, { outcome: args.outcome, positive, columns: args.columns });
      const hits = breakdowns.flatMap((b) => {
        if (b.q === null || b.q > Q) return [];
        const note = args.protected?.includes(b.by) ? PROTECTED_NOTE : "";
        const ref = findColumn(t, b.by);
        return [columnHit(ref, `the outcome rate differs across ${ref.column.header}${note}`)];
      });
      return output(hits, {
        positive: String(positive),
        tested: breakdowns.filter((b) => b.p !== null).length,
        ...Object.fromEntries(breakdowns.flatMap(rateMeasures)),
      });
    });
  },
};

const leakageArgs = outcomeArg.extend({ column: z.string().min(1) });

/** Non-empty share of a column inside each of the two outcome groups. */
function filledShares(ref: ColumnRef, outcome: Outcome): number[] {
  const { codes } = codesOf(outcome.ref.values);
  const filled = [0, 0];
  const rows = [0, 0];
  codes.forEach((code, r) => {
    if (code < 0) return;
    rows[code] = (rows[code] ?? 0) + 1;
    if ((ref.values[r] ?? null) !== null) filled[code] = (filled[code] ?? 0) + 1;
  });
  return filled.map((n, code) => n / (rows[code] ?? 1));
}

function leak(ref: ColumnRef, outcome: Outcome): string | null {
  const cuts = cutPoints(ref.values, outcome.ref.values);
  if (cuts.ok && cuts.cuts.length > 0)
    return `decides the outcome perfectly (cut at ${cuts.cuts.join(", ")})`;
  const shares = filledShares(ref, outcome);
  const onlyOne = Math.min(...shares) === 0 && Math.max(...shares) > FILLED_SHARE;
  return onlyOne ? "is filled only for one outcome value" : null;
}

export const targetLeakage: Tool<z.infer<typeof leakageArgs>> = {
  name: "target_leakage",
  family: "integrity",
  rule: "a column that decides the outcome perfectly (threshold_dependency with y = outcome), or is empty in one outcome group and over 95% filled in the other",
  args: leakageArgs,
  run(dataset, args) {
    const t = findTable(dataset, args.table);
    return withOutcome(t, args.outcome, (outcome) => {
      const ref = findColumn(t, args.column);
      const found = leak(ref, outcome);
      return output(found ? [columnHit(ref, `${ref.column.header} ${found}`)] : []);
    });
  },
};
