import { normalise } from "../tools/table";
import type { CubeCell } from "./build";
import { cubeName, fail, present, type MetricPlan, type PlanCube, type PlanOutcome } from "./plan-result";

/**
 * Plans on a derived cube (HR's monthly headcount) read its stored cells: code can't rebuild the derived table
 * at question time, so only the cube's own groupings answer. Filtering by a dimension groups by it too, so the
 * filtered value is shown beside its number. Hidden (small-group) cells stay hidden.
 */
const sameSet = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((d) => b.includes(d));

const matches = (cell: CubeCell, filters: MetricPlan["filters"]) =>
  filters.every((f) => f.values.map(normalise).includes(normalise(cell.key[f.dimension] ?? "")));

function setCells(plan: MetricPlan, cube: PlanCube & { cells: CubeCell[] }, set: string[]) {
  const all = cube.cells.filter((c) => sameSet(c.set, set));
  return { all, kept: all.filter((c) => matches(c, plan.filters)) };
}

const stored = (cube: PlanCube) =>
  cube.def.groupingSets.map((s) => (s.length ? s.join(" × ") : "total")).join(", ");

export function fromCells(plan: MetricPlan, cube: PlanCube & { cells: CubeCell[] }): PlanOutcome {
  const target = plan.target ?? "";
  const set = [...new Set([...plan.groupBy, ...plan.filters.map((f) => f.dimension)])];
  const { all, kept } = setCells(plan, cube, set);
  if (all.length === 0)
    return fail(`the cube ${cubeName(cube.def)} holds only these groupings: ${stored(cube)}`, set);
  return present(plan, kept, {
    def: cube.def,
    groupBy: set,
    target,
    rowsUsed: kept.reduce((n, c) => n + c.rows, 0),
  });
}

/** A derived cube's series over its time dimension, from the stored cells of that grouping, in time order. */
export function cellSeries(plan: MetricPlan, cube: PlanCube & { cells: CubeCell[] }, over: string) {
  const { kept } = setCells({ ...plan, filters: [] }, cube, [over]);
  return kept
    .map((c) => ({ month: c.key[over] ?? "", value: c.measures[plan.target ?? ""] ?? 0 }))
    .sort((a, b) => (a.month < b.month ? -1 : 1));
}
