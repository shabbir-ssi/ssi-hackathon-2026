import type { Table } from "../dataset/types";
import { aggregate } from "./additivity";
import type { CubeCell } from "./build";
import type { CubeDefinition } from "./definition";

/**
 * Tie-out (AC-29): for every summable measure, each grouping set's cells must add up to the total computed
 * straight from the raw column, independently of the cube. Semi-additive measures add up only in sets that
 * keep the time dimension; elsewhere they are period-end or average values, so they are not checked.
 */
const close = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b));

function groupBySet(cells: readonly CubeCell[]): Map<string, CubeCell[]> {
  const sets = new Map<string, CubeCell[]>();
  for (const cell of cells) {
    const key = JSON.stringify(cell.set);
    sets.set(key, [...(sets.get(key) ?? []), cell]);
  }
  return sets;
}

export function tieOut(
  def: CubeDefinition,
  table: Table,
  cells: readonly CubeCell[],
  timeDimension?: string,
): string[] {
  const summable = def.measures.filter(
    (m) => (m.agg === "sum" || m.agg === "count") && m.additivity !== "non_additive",
  );
  const raw = new Map(
    summable.map((m) => [
      m.name,
      aggregate(m, table.values[table.columns.findIndex((c) => c.id === m.column)] ?? []) ?? 0,
    ]),
  );
  const problems: string[] = [];
  for (const [key, group] of groupBySet(cells)) {
    const set = JSON.parse(key) as string[];
    for (const measure of summable) {
      if (measure.additivity === "semi_additive" && !(timeDimension && set.includes(timeDimension))) continue;
      const parts = group.reduce((acc, c) => acc + (c.measures[measure.name] ?? 0), 0);
      const expected = raw.get(measure.name) ?? 0;
      if (!close(parts, expected)) {
        problems.push(
          `${measure.name} by (${set.join(", ") || "total"}) adds to ${parts}; the data totals ${expected}`,
        );
      }
    }
  }
  return problems;
}
