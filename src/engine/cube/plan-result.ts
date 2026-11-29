import type { Cell, Table } from "../dataset/types";
import type { CubeCell } from "./build";
import type { CubeDefinition } from "./definition";

/**
 * Key 1's metric plan and what running it returns (spec §5.3 Ask step 5). A file has a set of cubes; the plan
 * names the one it computes from (`cube`), and code runs it there: rebuilt from the file's rows when the cube is
 * over the file's table, or read from the cube's stored cells when it is a derived table (HR headcount).
 */
export interface MetricPlan {
  kind: "pack_metric" | "cube" | "trend" | "none";
  /** The cube the plan computes from, by name; null or absent lets code pick the first cube that has it all. */
  cube?: string | null;
  target: string | null;
  groupBy: string[];
  filters: { dimension: string; values: string[] }[];
  order: "desc" | "asc" | null;
  limit: number | null;
  over: string | null;
  missing: string[];
}

export interface ResultTable {
  columns: string[];
  rows: Record<string, Cell>[];
  suppressed: number;
}

export interface TrendResult {
  direction: string;
  p: number;
  slope: number | null;
  changeAfter: string | null;
}

export type PlanOutcome =
  | {
      ok: true;
      result: ResultTable;
      formula: string;
      rowsUsed: number;
      interpretation: Record<string, string>;
      trend?: TrendResult;
    }
  | { ok: false; reason: string; missing: string[] };

/** One cube of the file's set: its definition and, when stored, its cells. */
export interface PlanCube {
  def: CubeDefinition;
  cells?: CubeCell[];
}

export interface PlanContext {
  table: Table;
  cubes: PlanCube[];
  packMetrics: {
    id: string;
    label: string;
    formula: string;
    value: number | Record<string, number> | null;
  }[];
}

export const fail = (reason: string, missing: string[] = []): PlanOutcome => ({ ok: false, reason, missing });

/** A cube's name in its set; cubes stored before sets had names go by their table. */
export const cubeName = (def: CubeDefinition) => def.name ?? def.table;

export const valueNames = (def: CubeDefinition) => [
  ...def.measures.map((m) => m.name),
  ...def.metrics.map((m) => m.name),
];

/** Orders cells by value when an order is asked for; ties (and unordered results) break on the group label. */
function rank(
  cells: CubeCell[],
  order: MetricPlan["order"],
  value: (c: CubeCell) => number | null,
): CubeCell[] {
  const sign = order === "asc" ? 1 : -1;
  const label = (c: CubeCell) => JSON.stringify(c.key);
  return [...cells].sort((a, b) => {
    const gap = Number(value(a) ?? -Infinity) - Number(value(b) ?? -Infinity);
    return order && gap !== 0 ? sign * gap : label(a) < label(b) ? -1 : 1;
  });
}

export interface Grouped {
  def: CubeDefinition;
  groupBy: string[];
  target: string;
  rowsUsed: number;
}

/** Turns one grouping's cells into the answer: ordered, limited, with hidden cells shown as hidden. */
export function present(plan: MetricPlan, cells: CubeCell[], g: Grouped): PlanOutcome {
  const value = (c: CubeCell) => c.measures[g.target] ?? c.metrics[g.target] ?? null;
  const shown = rank(cells, plan.order, value).slice(0, plan.limit ?? 50);
  const rows = shown.map((c) => ({ ...c.key, [g.target]: c.suppressed ? null : value(c) }));
  const metric = g.def.metrics.find((m) => m.name === g.target);
  const agg = g.def.measures.find((m) => m.name === g.target)?.agg ?? "sum";
  return {
    ok: true,
    result: { columns: [...g.groupBy, g.target], rows, suppressed: shown.filter((c) => c.suppressed).length },
    formula: metric ? metric.formula : `${agg}(${g.target})`,
    rowsUsed: g.rowsUsed,
    interpretation: {
      cube: cubeName(g.def),
      measure: g.target,
      ...(g.groupBy.length ? { by: g.groupBy.join(", ") } : {}),
      ...Object.fromEntries(plan.filters.map((f) => [f.dimension, f.values.join(", ")])),
    },
  };
}
