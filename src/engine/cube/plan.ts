import type { Cell, Table } from "../dataset/types";
import { normalise } from "../tools/table";
import { mannKendall, pettitt, theilSen } from "../stats/trend";
import { aggregate } from "./additivity";
import { buildCube, dimensionLabels } from "./build";
import type { CubeDefinition } from "./definition";
import { suppressSmallGroups } from "./suppress";

/**
 * Executes key 1's metric plan (spec §5.3 Ask step 5) with the cube engine: filters, groups, orders and
 * limits, recomputing ratios from parts and hiding small groups when the cube has a privacy floor.
 */
export interface MetricPlan {
  kind: "pack_metric" | "cube" | "trend" | "none";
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

export interface PlanContext {
  table: Table;
  def?: CubeDefinition;
  packMetrics: {
    id: string;
    label: string;
    formula: string;
    value: number | Record<string, number> | null;
  }[];
}

const fail = (reason: string, missing: string[] = []): PlanOutcome => ({ ok: false, reason, missing });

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

/** Orders cells by value when an order is asked for; ties (and unordered results) break on the group label. */
function rank<C extends { key: Record<string, string> }>(
  cells: C[],
  order: MetricPlan["order"],
  value: (c: C) => number | null,
): C[] {
  const sign = order === "asc" ? 1 : -1;
  const label = (c: C) => JSON.stringify(c.key);
  return [...cells].sort((a, b) => {
    const gap = Number(value(a) ?? -Infinity) - Number(value(b) ?? -Infinity);
    return order && gap !== 0 ? sign * gap : label(a) < label(b) ? -1 : 1;
  });
}

function cubeQuery(plan: MetricPlan, ctx: PlanContext): PlanOutcome {
  const def = ctx.def;
  if (!def) return fail("this file has no cube yet");
  const target = plan.target ?? "";
  const known = [...def.measures.map((m) => m.name), ...def.metrics.map((m) => m.name)];
  if (!known.includes(target)) return fail(`${target} is not a measure of this cube`, [target]);
  const groupBy = plan.groupBy.filter((g) => def.dimensions.some((d) => d.name === g));
  const table = filtered(ctx.table, def, plan.filters);
  const raw = buildCube({ ...def, groupingSets: [groupBy] }, table).filter(
    (c) => c.set.length === groupBy.length && groupBy.every((g) => c.set.includes(g)),
  );
  const cells = def.privacy ? suppressSmallGroups(raw, def.privacy.minGroupSize) : raw;
  const value = (c: (typeof cells)[number]) => c.measures[target] ?? c.metrics[target] ?? null;
  const sorted = rank(cells, plan.order, value);
  const shown = sorted.slice(0, plan.limit ?? 50);
  const rows = shown.map((c) => ({ ...c.key, [target]: c.suppressed ? null : value(c) }));
  const metric = def.metrics.find((m) => m.name === target);
  const interpretation = {
    measure: target,
    ...(groupBy.length ? { by: groupBy.join(", ") } : {}),
    ...Object.fromEntries(plan.filters.map((f) => [f.dimension, f.values.join(", ")])),
  };
  return {
    ok: true,
    result: { columns: [...groupBy, target], rows, suppressed: shown.filter((c) => c.suppressed).length },
    formula: metric
      ? metric.formula
      : `${def.measures.find((m) => m.name === target)?.agg ?? "sum"}(${target})`,
    rowsUsed: table.rows,
    interpretation,
  };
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

function trend(plan: MetricPlan, ctx: PlanContext): PlanOutcome {
  const def = ctx.def;
  const measure = def?.measures.find((m) => m.name === plan.target);
  const over = def?.dimensions.find((d) => d.name === plan.over);
  if (!def || !measure || !over)
    return fail("a trend needs a cube measure and a date dimension", [
      plan.target ?? "measure",
      plan.over ?? "date",
    ]);
  const table = filtered(ctx.table, def, plan.filters);
  const series = monthlySeries(table, over.column, measure);
  return {
    ok: true,
    result: {
      columns: ["month", measure.name],
      rows: series.map((s) => ({ month: s.month, [measure.name]: s.value })),
      suppressed: 0,
    },
    formula: `Mann-Kendall, Theil–Sen and Pettitt on monthly ${measure.agg}(${measure.name})`,
    rowsUsed: table.rows,
    interpretation: { measure: measure.name, over: "month" },
    trend: trendStats(series),
  };
}

export function executePlan(plan: MetricPlan, ctx: PlanContext): PlanOutcome {
  if (plan.kind === "pack_metric") return packMetric(plan, ctx);
  if (plan.kind === "cube") return cubeQuery(plan, ctx);
  if (plan.kind === "trend") return trend(plan, ctx);
  return fail("no catalogue measure answers this question", plan.missing);
}
