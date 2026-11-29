import type { Cell, Table } from "../dataset/types";
import { normalise } from "../tools/table";
import { mannKendall, pettitt, theilSen } from "../stats/trend";
import { aggregate } from "./additivity";
import { buildCube, dimensionLabels } from "./build";
import type { CubeDefinition } from "./definition";
import { pickCube } from "./pick";
import { cellSeries, fromCells } from "./plan-cells";
import {
  cubeName,
  fail,
  present,
  valueNames,
  type MetricPlan,
  type PlanContext,
  type PlanCube,
  type PlanOutcome,
  type TrendResult,
} from "./plan-result";
import { cubeSource } from "./rollup";
import { suppressSmallGroups } from "./suppress";

export type { MetricPlan, PlanContext, PlanCube, PlanOutcome, ResultTable, TrendResult } from "./plan-result";

/**
 * Executes key 1's metric plan (spec §5.3 Ask step 5) with the cube engine, on the cube of the set the plan
 * names: filters, groups, orders and limits, recomputing ratios from parts and hiding small groups when the cube
 * has a privacy floor. A cube over the file's table (or its roll-up) is rebuilt from the rows; a derived cube is
 * read from its stored cells.
 */
function packMetric(plan: MetricPlan, ctx: PlanContext): PlanOutcome {
  const metric = ctx.packMetrics.find((m) => m.id === plan.target);
  if (!metric || metric.value === null)
    return fail(`metric ${plan.target ?? "?"} is not available for this file`);
  const rows =
    typeof metric.value === "number"
      ? [{ metric: metric.label, value: metric.value }]
      : Object.entries(metric.value).map(([key, value]) => ({ key, value }));
  return {
    ok: true,
    result: { columns: Object.keys(rows[0] ?? {}), rows, suppressed: 0 },
    formula: metric.formula,
    rowsUsed: ctx.table.rows,
    interpretation: { metric: metric.label },
  };
}

/** The table restricted to rows whose dimension labels match the filters (normalised comparison). */
function filtered(table: Table, def: CubeDefinition, filters: MetricPlan["filters"]): Table {
  const keep = Array.from({ length: table.rows }, () => true);
  for (const f of filters) {
    const dim = def.dimensions.find((d) => d.name === f.dimension);
    const index = table.columns.findIndex((c) => c.id === dim?.column);
    if (!dim || index < 0) continue;
    const wanted = new Set(f.values.map(normalise));
    dimensionLabels(dim, table.values[index] ?? []).forEach(
      (label, r) => (keep[r] = Boolean(keep[r]) && wanted.has(normalise(label))),
    );
  }
  const rows = keep.flatMap((k, r) => (k ? [r] : []));
  return { ...table, rows: rows.length, values: table.values.map((col) => rows.map((r) => col[r] ?? null)) };
}

/** The cube's rows after the plan's filters: the file's table, or its roll-up, filtered. */
function rowsFor(plan: MetricPlan, def: CubeDefinition, table: Table): Table | string {
  const source = cubeSource(def, table);
  return "problems" in source ? source.problems.join("; ") : filtered(source.table, def, plan.filters);
}

function cubeQuery(plan: MetricPlan, def: CubeDefinition, table: Table): PlanOutcome {
  const target = plan.target ?? "";
  if (!valueNames(def).includes(target)) return fail(`${target} is not a measure of this cube`, [target]);
  const groupBy = plan.groupBy.filter((g) => def.dimensions.some((d) => d.name === g));
  const rows = rowsFor(plan, def, table);
  if (typeof rows === "string") return fail(rows);
  const raw = buildCube({ ...def, groupingSets: [groupBy] }, rows).filter(
    (c) => c.set.length === groupBy.length && groupBy.every((g) => c.set.includes(g)),
  );
  const cells = def.privacy ? suppressSmallGroups(raw, def.privacy.minGroupSize) : raw;
  return present(plan, cells, { def, groupBy, target, rowsUsed: rows.rows });
}

/** Monthly totals of one measure (its own aggregation), ordered by month. */
function monthlySeries(table: Table, dateColumn: string, measure: CubeDefinition["measures"][number]) {
  const dates = table.values[table.columns.findIndex((c) => c.id === dateColumn)] ?? [];
  const values = table.values[table.columns.findIndex((c) => c.id === measure.column)] ?? [];
  const buckets = new Map<string, Cell[]>();
  dates.forEach((d, r) => {
    if (typeof d === "string")
      buckets.set(d.slice(0, 7), [...(buckets.get(d.slice(0, 7)) ?? []), values[r] ?? null]);
  });
  return [...buckets]
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([month, cells]) => ({ month, value: aggregate(measure, cells) ?? 0 }));
}

function trendStats(series: { month: string; value: number }[]): TrendResult {
  const ys = series.map((s) => s.value);
  const mk = mannKendall(ys);
  const change = pettitt(ys);
  const significant = mk.applicable && mk.p < 0.05;
  return {
    direction: mk.applicable ? mk.direction : "not enough months",
    p: mk.applicable ? mk.p : 1,
    slope: significant ? theilSen(ys).slope : null,
    changeAfter: change.applicable && change.p < 0.05 ? (series[change.changeAfter]?.month ?? null) : null,
  };
}

type Series = { series: { month: string; value: number }[]; rowsUsed: number } | string;

function seriesFor(plan: MetricPlan, cube: PlanCube, table: Table): Series {
  const { def } = cube;
  const measure = def.measures.find((m) => m.name === plan.target);
  const over = def.dimensions.find((d) => d.name === plan.over);
  if (!measure || !over) return "a trend needs a cube measure and a date dimension";
  if (def.table !== table.id) {
    const series = cube.cells ? cellSeries(plan, { ...cube, cells: cube.cells }, over.name) : [];
    return { series, rowsUsed: (cube.cells ?? []).filter((c) => c.set.length === 0)[0]?.rows ?? 0 };
  }
  const rows = rowsFor(plan, def, table);
  return typeof rows === "string"
    ? rows
    : { series: monthlySeries(rows, over.column, measure), rowsUsed: rows.rows };
}

function trend(plan: MetricPlan, cube: PlanCube, table: Table): PlanOutcome {
  const built = seriesFor(plan, cube, table);
  if (typeof built === "string") return fail(built, [plan.target ?? "measure", plan.over ?? "date"]);
  const target = plan.target ?? "";
  const agg = cube.def.measures.find((m) => m.name === target)?.agg ?? "sum";
  return {
    ok: true,
    result: {
      columns: ["month", target],
      rows: built.series.map((s) => ({ month: s.month, [target]: s.value })),
      suppressed: 0,
    },
    formula: `Mann-Kendall, Theil–Sen and Pettitt on monthly ${agg}(${target})`,
    rowsUsed: built.rowsUsed,
    interpretation: { cube: cubeName(cube.def), measure: target, over: "month" },
    trend: trendStats(built.series),
  };
}

function onCube(plan: MetricPlan, ctx: PlanContext): PlanOutcome {
  const picked = pickCube(plan, ctx.cubes);
  if ("reason" in picked) return fail(picked.reason, picked.missing);
  const { cube } = picked;
  if (plan.kind === "trend") return trend(plan, cube, ctx.table);
  if (cube.def.table === ctx.table.id) return cubeQuery(plan, cube.def, ctx.table);
  return cube.cells
    ? fromCells(plan, { ...cube, cells: cube.cells })
    : fail(`the cube ${cubeName(cube.def)} is not stored`);
}

export function executePlan(plan: MetricPlan, ctx: PlanContext): PlanOutcome {
  if (plan.kind === "pack_metric") return packMetric(plan, ctx);
  if (plan.kind === "cube" || plan.kind === "trend") return onCube(plan, ctx);
  return fail("no catalogue measure answers this question", plan.missing);
}
