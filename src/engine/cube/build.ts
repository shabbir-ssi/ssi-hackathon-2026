import { ValidationError } from "@/lib/errors";
import type { Cell, Table } from "../dataset/types";
import { aggregate, rollupAcrossTime } from "./additivity";
import { grainColumns, type CubeDefinition, type Dimension, type Measure } from "./definition";
import { evaluateFormula, parseFormula } from "./formula";
import { timeLabel } from "./time";
import { timeDimension } from "./validate";

/**
 * Builds every grouping set of a validated cube in memory (the GROUPING SETS of SQL:1999). Each cell holds
 * its measures, its metrics recomputed from those measures, and how many rows and entities it covers.
 */
export interface CubeCell {
  set: string[];
  key: Record<string, string>;
  measures: Record<string, number | null>;
  metrics: Record<string, number | null>;
  rows: number;
  /** Distinct values of the first grain column: the "people" a privacy threshold counts. */
  entities: number;
  suppressed?: boolean;
}

export const CUBE_LIMITS = { maxDimensionValues: 50, keepTop: 49, maxCells: 200_000 } as const;
export const OTHER = "Other";
export const BLANK = "(blank)";

const label = (value: Cell) => (value === null || value === "" ? BLANK : String(value));

function columnOf(table: Table, id: string): Cell[] {
  const index = table.columns.findIndex((c) => c.id === id);
  return table.values[index] ?? [];
}

/**
 * Labels for one dimension, with everything outside the top N (by rows, then name) folded into "Other". A time
 * level labels each date by its period (2026-03, 2026-Q1) and is never folded: every period stays.
 */
export function dimensionLabels(dimension: Dimension, values: readonly Cell[]): string[] {
  const grain = dimension.timeGrain;
  if (grain) return values.map((v) => timeLabel(v, grain) ?? BLANK);
  const labels = values.map(label);
  const counts = new Map<string, number>();
  for (const l of labels) counts.set(l, (counts.get(l) ?? 0) + 1);
  const limit = dimension.topN ?? CUBE_LIMITS.keepTop;
  if (counts.size <= (dimension.topN ?? CUBE_LIMITS.maxDimensionValues)) return labels;
  const kept = new Set(
    [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
      .slice(0, limit)
      .map(([l]) => l),
  );
  return labels.map((l) => (kept.has(l) ? l : OTHER));
}

interface Prepared {
  labels: Map<string, string[]>;
  measureValues: Map<string, Cell[]>;
  entityValues: Cell[];
  time?: Dimension;
}

function prepare(def: CubeDefinition, table: Table): Prepared {
  const time = timeDimension(def, table);
  return {
    labels: new Map(def.dimensions.map((d) => [d.name, dimensionLabels(d, columnOf(table, d.column))])),
    measureValues: new Map(def.measures.map((m) => [m.name, columnOf(table, m.column)])),
    entityValues: columnOf(table, grainColumns(def)[0] ?? ""),
    ...(time ? { time } : {}),
  };
}

function measureValue(
  measure: Measure,
  rows: readonly number[],
  set: readonly string[],
  p: Prepared,
): number | null {
  const values = p.measureValues.get(measure.name) ?? [];
  const pick = (rs: readonly number[]) => rs.map((r) => values[r] ?? null);
  if (measure.additivity !== "semi_additive" || !p.time || set.includes(p.time.name)) {
    return aggregate(measure, pick(rows));
  }
  // Semi-additive and time is rolled up: total each period first, then take period-end or average.
  const periods = new Map<string, number[]>();
  const timeLabels = p.labels.get(p.time.name) ?? [];
  for (const r of rows)
    periods.set(timeLabels[r] ?? BLANK, [...(periods.get(timeLabels[r] ?? BLANK) ?? []), r]);
  const totals = [...periods.entries()].map(([period, rs]) => ({
    period,
    value: aggregate(measure, pick(rs)),
  }));
  return rollupAcrossTime(measure, totals);
}

function groupRows(set: readonly string[], rowCount: number, p: Prepared): Map<string, number[]> {
  const groups = new Map<string, number[]>();
  for (let r = 0; r < rowCount; r += 1) {
    const key = JSON.stringify(set.map((d) => p.labels.get(d)?.[r] ?? BLANK));
    const rows = groups.get(key);
    if (rows) rows.push(r);
    else groups.set(key, [r]);
  }
  return groups;
}

interface Group {
  set: string[];
  key: string;
  rows: number[];
}

function buildCell(def: CubeDefinition, { set, key, rows }: Group, p: Prepared): CubeCell {
  const parts = JSON.parse(key) as string[];
  const measures = Object.fromEntries(def.measures.map((m) => [m.name, measureValue(m, rows, set, p)]));
  const metrics = Object.fromEntries(
    def.metrics.map((m) => [m.name, evaluateFormula(parseFormula(m.formula), measures)]),
  );
  return {
    set,
    key: Object.fromEntries(set.map((d, i) => [d, parts[i] ?? BLANK])),
    measures,
    metrics,
    rows: rows.length,
    entities: new Set(rows.map((r) => p.entityValues[r] ?? null)).size,
  };
}

/** Builds the cube. Call validateCube first; this assumes the definition matches the table. */
export function buildCube(def: CubeDefinition, table: Table): CubeCell[] {
  const prepared = prepare(def, table);
  const sets = def.groupingSets.some((s) => s.length === 0) ? def.groupingSets : [[], ...def.groupingSets];
  const cells: CubeCell[] = [];
  for (const set of sets) {
    for (const [key, rows] of groupRows(set, table.rows, prepared)) {
      cells.push(buildCell(def, { set, key, rows }, prepared));
      if (cells.length > CUBE_LIMITS.maxCells) {
        throw new ValidationError(
          `cube exceeds ${CUBE_LIMITS.maxCells} cells; use fewer or smaller dimensions`,
        );
      }
    }
  }
  return cells;
}

/** Cells of one grouping set, in a stable order (for slices sent to models and shown on screen). */
export function slice(cells: readonly CubeCell[], set: readonly string[], limit = 50): CubeCell[] {
  const wanted = JSON.stringify([...set].sort());
  return cells
    .filter((c) => JSON.stringify([...c.set].sort()) === wanted)
    .sort((a, b) => (JSON.stringify(a.key) < JSON.stringify(b.key) ? -1 : 1))
    .slice(0, limit);
}
