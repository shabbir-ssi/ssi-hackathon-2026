import { z } from "zod";
import type { Cell, Table } from "../dataset/types";
import { median } from "../stats/basic";
import { benford as benfordTest } from "../stats/benford";
import { benjaminiHochberg } from "../stats/correlation";
import { fisherExact } from "../stats/fisher";
import { modifiedZ as modifiedZTest, shapeOutliers, tukeyFences as tukeyTest } from "../stats/outliers";
import { ols as olsFit } from "../stats/regression";
import { mannKendall as mkTest, pettitt as pettittTest, theilSen as theilSenFit } from "../stats/trend";
import {
  column,
  columnArg,
  findColumn,
  findTable,
  hitAt,
  numericRows,
  pairHit,
  tableArg,
  type ColumnRef,
} from "./table";
import { notApplicable, output, type Tool, type ToolOutput } from "./types";
import { pairSpearman } from "./views";

/**
 * Statistical tools (spec §5.9.3): thin, argument-checked wrappers over src/engine/stats. Each states when
 * it does not apply rather than guessing, and patterns are Observations, never causes.
 */

const ALPHA = 0.05;

function outlierTool(
  name: "modified_z" | "tukey_fences",
  test: typeof modifiedZTest,
  rule: string,
): Tool<z.infer<typeof columnArg>> {
  return {
    name,
    family: "statistics",
    rule,
    args: columnArg,
    run(dataset, args) {
      const ref = column(dataset, args);
      const points = numericRows(ref.values);
      const result = test(points.map((p) => p.value));
      if (!result.applicable) return notApplicable(result.reason);
      const hits = result.flagged.map((i) =>
        hitAt(ref, points[i]?.row ?? 0, `outlier by ${result.threshold}`),
      );
      return output(hits, { n: points.length, threshold: result.threshold });
    },
  };
}

const groupedArgs = columnArg.extend({ group: z.string().min(1).optional() });

/** Row groups by the value of a category column (rows with an empty group value are left out). */
function groupsOf(table: Table, group: string, points: { row: number; value: number }[]) {
  const keys = findColumn(table, group).values;
  const groups = new Map<string, { row: number; value: number }[]>();
  for (const p of points) {
    const key = keys[p.row];
    if (key === null || key === undefined || key === "") continue;
    const list = groups.get(String(key)) ?? [];
    list.push(p);
    groups.set(String(key), list);
  }
  return [...groups.values()];
}

const SCORE_RULE = "0.6745·(x − median) / MAD (MeanAD form when MAD = 0); flag |M| > 3.5 (n ≥ 10)";

/**
 * The modified z-score; with `group`, each value is scored against its own group's median and spread (a unit
 * price against the same product's prices). Groups under 10 values are not scored.
 */
type Point = { row: number; value: number };

/** One group's flagged rows, each hit saying how far its value sits from the group's median. */
function groupHits(ref: ColumnRef, g: Point[], label: string) {
  const values = g.map((p) => p.value);
  const result = modifiedZTest(values);
  if (!result.applicable) return null;
  const mid = median(values);
  return result.flagged.map((i) =>
    hitAt(ref, g[i]?.row ?? 0, `${g[i]?.value} against a median of ${mid}${label} (|M| > 3.5)`),
  );
}

/** Each group's hits, and how many groups were scored, held one value throughout, or had under 10 values. */
function scoreGroups(ref: ColumnRef, groups: Point[][], label: string) {
  const counts = { groups: groups.length, scored: 0, oneValue: 0, small: 0 };
  const hits = groups.flatMap((g) => {
    const found = groupHits(ref, g, label);
    if (found) counts.scored += 1;
    else if (g.length < 10) counts.small += 1;
    else counts.oneValue += 1;
    return found ?? [];
  });
  return { hits, counts };
}

export const modifiedZ: Tool<z.infer<typeof groupedArgs>> = {
  name: "modified_z",
  family: "statistics",
  rule: SCORE_RULE,
  args: groupedArgs,
  run(dataset, args) {
    const ref = column(dataset, args);
    const points = numericRows(ref.values);
    if (!args.group) {
      const result = modifiedZTest(points.map((p) => p.value));
      if (!result.applicable) return notApplicable(result.reason);
      const hits = groupHits(ref, points, "") ?? [];
      return output(hits, {
        n: points.length,
        median: median(points.map((p) => p.value)),
        threshold: "|M| > 3.5",
      });
    }
    const { hits, counts } = scoreGroups(
      ref,
      groupsOf(ref.table, args.group, points),
      ` for its ${args.group}`,
    );
    if (counts.scored === 0) return notApplicable(`no ${args.group} group has 10 values that differ`);
    return output(hits, {
      groups: counts.groups,
      groups_scored: counts.scored,
      groups_with_one_value: counts.oneValue,
      groups_under_10: counts.small,
      threshold: "|M| > 3.5",
    });
  },
};
export const tukeyFences = outlierTool(
  "tukey_fences",
  tukeyTest,
  "outside Q1 − 1.5·IQR or Q3 + 1.5·IQR (n ≥ 10)",
);

const seriesArgs = columnArg.extend({ order: z.string().min(1).optional() });
type SeriesArgs = z.infer<typeof seriesArgs>;

/** A column's numbers in row order, or sorted by an order column (usually a date). */
function series(table: Table, ref: ColumnRef, order?: string): { row: number; value: number }[] {
  const points = numericRows(ref.values);
  if (!order) return points;
  const keys = findColumn(table, order).values;
  const key = (row: number) => String(keys[row] ?? "");
  return [...points].sort((a, b) =>
    key(a.row) < key(b.row) ? -1 : key(a.row) > key(b.row) ? 1 : a.row - b.row,
  );
}

function trendTool(
  name: "mann_kendall" | "theil_sen" | "pettitt",
  rule: string,
  run: (t: Table, ref: ColumnRef, s: { row: number; value: number }[]) => ToolOutput,
): Tool<SeriesArgs> {
  return {
    name,
    family: "statistics",
    rule,
    args: seriesArgs,
    run(dataset, args) {
      const t = findTable(dataset, args.table);
      const ref = findColumn(t, args.column);
      return run(t, ref, series(t, ref, args.order));
    },
  };
}

const where = (ref: ColumnRef) => `${ref.table.id}.${ref.column.header}`;

export const mannKendall = trendTool(
  "mann_kendall",
  "S = Σ sign(xⱼ − xᵢ), tie-corrected; trend when p < 0.05 (n ≥ 8)",
  (_t, ref, s) => {
    const result = mkTest(s.map((p) => p.value));
    if (!result.applicable) return notApplicable(result.reason);
    const hits =
      result.p < ALPHA
        ? [{ table: ref.table.id, where: where(ref), detail: `monotonic ${result.direction} trend` }]
        : [];
    return output(hits, { s: result.s, z: result.z, p: result.p, n: result.n });
  },
);

export const theilSen = trendTool(
  "theil_sen",
  "median of pairwise slopes; only after a significant Mann-Kendall trend",
  (_t, ref, s) => {
    const values = s.map((p) => p.value);
    const trend = mkTest(values);
    if (!trend.applicable || trend.p >= ALPHA) return notApplicable("no significant Mann-Kendall trend");
    const fit = theilSenFit(values);
    return output([], { slope: fit.slope, intercept: fit.intercept, n: values.length });
  },
);

export const pettitt = trendTool(
  "pettitt",
  "rank-based single change point; p < 0.05 (n ≥ 12)",
  (_t, ref, s) => {
    const result = pettittTest(s.map((p) => p.value));
    if (!result.applicable) return notApplicable(result.reason);
    const at = s[result.changeAfter]?.row ?? 0;
    const hits =
      result.p < ALPHA ? [hitAt(ref, at, `level shifts from here (after ${result.changeAfter} points)`)] : [];
    return output(hits, { k: result.k, changeAfter: result.changeAfter, p: result.p });
  },
);

const olsArgs = tableArg.extend({ y: z.string().min(1), x: z.array(z.string().min(1)).min(1).max(5) });

export const ols: Tool<z.infer<typeof olsArgs>> = {
  name: "ols",
  family: "statistics",
  rule: "least squares with intercept (Householder QR); context only, never a finding",
  args: olsArgs,
  run(dataset, args) {
    const t = findTable(dataset, args.table);
    const y = findColumn(t, args.y).values;
    const xs = args.x.map((c) => findColumn(t, c).values);
    const isNum = (v: Cell): v is number => typeof v === "number" && Number.isFinite(v);
    const rows = Array.from({ length: t.rows }, (_, r) => r).filter(
      (r) => isNum(y[r] ?? null) && xs.every((x) => isNum(x[r] ?? null)),
    );
    if (rows.length <= args.x.length + 1) return notApplicable("not enough complete rows");
    const fit = olsFit(
      rows.map((r) => [1, ...xs.map((x) => Number(x[r]))]),
      rows.map((r) => Number(y[r])),
      true,
    );
    return output([], {
      ...Object.fromEntries(
        fit.coefficients.map((b, i) => [i === 0 ? "intercept" : (args.x[i - 1] ?? `b${i}`), b]),
      ),
      rSquared: fit.rSquared,
      n: rows.length,
    });
  },
};

const spearmanArgs = tableArg.extend({ columns: z.array(z.string().min(1)).min(2).max(60) });

export const spearmanBh: Tool<z.infer<typeof spearmanArgs>> = {
  name: "spearman_bh",
  family: "statistics",
  rule: "Spearman ρ for each pair, Benjamini–Hochberg at q = 0.05; a relation, never a cause",
  args: spearmanArgs,
  run(dataset, args) {
    const t = findTable(dataset, args.table);
    const refs = args.columns.map((c) => findColumn(t, c));
    const pairs = refs.flatMap((a, i) => refs.slice(i + 1).map((b) => [a, b] as const));
    const tests = pairs.map(([a, b]) => ({ a, b, ...pairSpearman(a.values, b.values) }));
    // A column with one value has no correlation to test: it is never significant.
    const keep = benjaminiHochberg(tests.map((x) => (Number.isNaN(x.p) ? 1 : x.p)));
    const hits = tests.flatMap((x, i) => (keep[i] ? [pairHit(x.a, x.b, `ρ = ${x.rho.toFixed(3)}`)] : []));
    return output(hits, Object.fromEntries(tests.map((x) => [`${x.a.column.id}~${x.b.column.id}`, x.rho])));
  },
};

const EXTREME_SHOWN = 10;

export const outliers: Tool<z.infer<typeof columnArg>> = {
  name: "outliers",
  family: "statistics",
  rule: "method picked from the column's shape: |skewness| ≤ 1 → fences on x; skewed and all > 0 → on log(x); skewed with zeros → on log(1 + x); otherwise the modified z-score. Fences are far-out: Q1 − 3·IQR, Q3 + 3·IQR. The 10 most extreme rows are shown (n ≥ 10, ≥ 20 distinct values)",
  args: columnArg,
  run(dataset, args) {
    const ref = column(dataset, args);
    const points = numericRows(ref.values);
    const result = shapeOutliers(points.map((p) => p.value));
    if (!result.applicable) return notApplicable(result.reason);
    const score = (i: number) => Math.abs(result.scores?.[i] ?? 0);
    const extreme = [...result.flagged].sort((a, b) => score(b) - score(a) || a - b).slice(0, EXTREME_SHOWN);
    const hits = extreme.map((i) =>
      hitAt(ref, points[i]?.row ?? 0, `outlier by ${result.method}: ${result.threshold}`),
    );
    return output(hits, { hits: result.flagged.length, n: points.length, method: result.method });
  },
};

const scalar = z.union([z.string(), z.number(), z.boolean()]);
const fisherArgs = tableArg.extend({
  group: z.string().min(1),
  focus: scalar,
  outcome: z.string().min(1),
  positive: scalar,
});

/** [focus & positive, focus & other, rest & positive, rest & other], skipping rows with a gap. */
function contingency(
  group: readonly Cell[],
  outcome: readonly Cell[],
  focus: Cell,
  positive: Cell,
): [number, number, number, number] {
  const cells: [number, number, number, number] = [0, 0, 0, 0];
  group.forEach((g, r) => {
    if (g === null || (outcome[r] ?? null) === null) return;
    const index = (g === focus ? 0 : 2) + (outcome[r] === positive ? 0 : 1);
    cells[index as 0 | 1 | 2 | 3] += 1;
  });
  return cells;
}

export const fisherExactTool: Tool<z.infer<typeof fisherArgs>> = {
  name: "fisher_exact",
  family: "statistics",
  rule: "2×2 table (focus group vs the rest × outcome), two-sided Fisher's exact test, p < 0.05",
  args: fisherArgs,
  run(dataset, args) {
    const t = findTable(dataset, args.table);
    const [a, b, c, d] = contingency(
      findColumn(t, args.group).values,
      findColumn(t, args.outcome).values,
      args.focus,
      args.positive,
    );
    const p = fisherExact(a, b, c, d);
    const hits =
      p < ALPHA
        ? [
            {
              table: t.id,
              where: `${t.id}.${args.group} = ${String(args.focus)}`,
              detail: `rate gap is significant (p = ${p.toPrecision(3)})`,
            },
          ]
        : [];
    return output(hits, { a, b, c, d, p });
  },
};

export const benford: Tool<z.infer<typeof columnArg>> = {
  name: "benford",
  family: "statistics",
  rule: "first-digit MAD: ≤ 0.006 close, ≤ 0.012 acceptable, ≤ 0.015 marginal, above = nonconformity (n ≥ 300, ≥ 2 orders)",
  args: columnArg,
  run(dataset, args) {
    const ref = column(dataset, args);
    const result = benfordTest(numericRows(ref.values).map((p) => p.value));
    if (!result.applicable) return notApplicable(result.reason);
    const flagged = result.conformity === "nonconformity" || result.conformity === "marginal conformity";
    const hits = flagged
      ? [
          {
            table: ref.table.id,
            where: where(ref),
            detail: `${result.conformity} (MAD ${result.mad.toFixed(4)}); common practice screen, not proof`,
          },
        ]
      : [];
    return output(hits, { mad: result.mad, conformity: result.conformity, n: result.n });
  },
};
