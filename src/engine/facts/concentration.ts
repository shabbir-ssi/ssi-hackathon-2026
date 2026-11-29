import type { Cell } from "../dataset/types";
import { pairSpearman } from "../tools/views";
import { fact, label, nameable, pct, round, type Pick } from "./columns";
import type { Fact } from "./types";

/** Top contributors, concentration, group averages and the strongest related pair, all computed by code. */
export interface Group {
  value: Cell;
  rows: number;
  total: number;
}

/** Each group's row count and total of `measure` (when given), largest total (or count) first. */
export function groupsOf(by: Pick, measure?: Pick): Group[] {
  const out = new Map<Cell, Group>();
  by.values.forEach((v, r) => {
    if (v === null) return;
    const g = out.get(v) ?? { value: v, rows: 0, total: 0 };
    const x = measure?.values[r];
    g.rows += 1;
    if (typeof x === "number" && Number.isFinite(x)) g.total += x;
    out.set(v, g);
  });
  const size = (g: Group) => (measure ? g.total : g.rows);
  return [...out.values()].sort((a, b) => size(b) - size(a));
}

const share = (groups: readonly Group[], n: number, whole: number) =>
  pct(
    groups.slice(0, n).reduce((s, g) => s + g.total, 0),
    whole,
  );

/** How much of the measure the largest group and the ten largest groups hold. */
export function concentrationFacts(measure: Pick, by: Pick, privacy: boolean): Fact[] {
  const groups = groupsOf(by, measure);
  const whole = groups.reduce((s, g) => s + g.total, 0);
  const [top] = groups;
  if (!top || whole <= 0) return [];
  const key = `${measure.slug}_by_${by.slug}`;
  const m = measure.column.header;
  const b = by.column.header;
  return [
    ...fact(`${key}.groups`, `different ${b} values with a ${m}`, groups.length),
    ...(nameable(top.rows, privacy)
      ? fact(`${key}.top`, `${b} with the largest total ${m}`, label(top.value))
      : []),
    ...fact(`${key}.top_total`, `total ${m} of the largest ${b}`, round(top.total)),
    ...fact(`${key}.top_share_pct`, `percent of all ${m} held by the largest ${b}`, share(groups, 1, whole)),
    ...fact(
      `${key}.top10_share_pct`,
      `percent of all ${m} held by the ten largest ${b} values`,
      share(groups, 10, whole),
    ),
  ];
}

/** The groups with the highest and lowest average measure (groups of at least 5 rows only). */
export function groupMeanFacts(measure: Pick, by: Pick, prefix: string): Fact[] {
  const groups = groupsOf(by, measure)
    .filter((g) => g.rows >= 5)
    .map((g) => ({ ...g, avg: g.total / g.rows }))
    .sort((a, b) => b.avg - a.avg);
  const high = groups[0];
  const low = groups.at(-1);
  if (!high || !low || groups.length < 2) return [];
  const key = `${prefix}${measure.slug}_by_${by.slug}`;
  const m = measure.column.header;
  const b = by.column.header;
  return [
    ...fact(`${key}.highest_mean_group`, `${b} with the highest average ${m}`, label(high.value)),
    ...fact(`${key}.highest_mean`, `highest average ${m} of any ${b}`, round(high.avg)),
    ...fact(`${key}.lowest_mean_group`, `${b} with the lowest average ${m}`, label(low.value)),
    ...fact(`${key}.lowest_mean`, `lowest average ${m} of any ${b}`, round(low.avg)),
  ];
}

/** The most related pair of measures by Spearman's rank correlation: an association, never a cause. */
export function relationshipFacts(measures: readonly Pick[]): Fact[] {
  const pairs = measures.flatMap((a, i) =>
    measures.slice(i + 1).map((b) => ({ a, b, rho: pairSpearman(a.values, b.values).rho })),
  );
  const best = pairs
    .filter((p) => Number.isFinite(p.rho))
    .sort((x, y) => Math.abs(y.rho) - Math.abs(x.rho))[0];
  if (!best) return [];
  return [
    ...fact(
      "related.pair",
      "the two number columns that move together most",
      `${best.a.column.header} and ${best.b.column.header}`,
    ),
    ...fact("related.rho", "their rank correlation (−1 to 1; an association, not a cause)", round(best.rho)),
  ];
}
