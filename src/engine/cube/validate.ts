import { LEVEL_NAME, RATE_NAME } from "../dataset/names";
import type { Column, Table } from "../dataset/types";
import { grainColumns, type CubeDefinition, type Measure } from "./definition";
import { timeRank } from "./time";

/**
 * Checks a valid-shaped CubeDefinition against the actual table (AC-29). Every problem is returned as a
 * plain sentence: it becomes the feedback for the cube architect's next attempt and the reason shown on
 * the Data cube panel.
 */

/** The finest date dimension: the period a semi-additive measure is totalled by before it rolls up. */
export const timeDimension = (def: CubeDefinition, table: Table) =>
  def.dimensions
    .filter((d) => table.columns.find((c) => c.id === d.column)?.physical === "date")
    .sort((a, b) => timeRank(a) - timeRank(b))[0];

const rowKey = (table: Table, columns: readonly number[], r: number) =>
  JSON.stringify(columns.map((c) => table.values[c]?.[r] ?? null));

/**
 * The first row whose grain repeats an earlier row's while the two rows differ elsewhere, or -1. A row identical
 * in every column is a duplicate row, which the `uniqueness` check reports; it does not make a grain wrong.
 */
export function grainRepeat(table: Table, columns: readonly number[]): number {
  const all = table.columns.map((_, i) => i);
  const seen = new Map<string, string>();
  for (let r = 0; r < table.rows; r += 1) {
    const key = rowKey(table, columns, r);
    const whole = rowKey(table, all, r);
    const earlier = seen.get(key);
    if (earlier === undefined) seen.set(key, whole);
    else if (earlier !== whole) return r;
  }
  return -1;
}

function grainProblems(def: CubeDefinition, table: Table, index: Map<string, number>): string[] {
  const columns = grainColumns(def);
  const missing = columns.filter((c) => !index.has(c));
  if (missing.length > 0) return [`grain column(s) not in table: ${missing.join(", ")}`];
  const repeat = grainRepeat(
    table,
    columns.map((c) => index.get(c) ?? -1),
  );
  return repeat < 0
    ? []
    : [`grain (${columns.join(", ")}) is not unique: row ${repeat + 1} repeats an earlier row`];
}

function additivityProblem(measure: Measure, column: Column): string | null {
  const label = `${measure.name} ${column.id} ${column.header}`;
  if (measure.additivity !== "additive") return null;
  if (measure.agg !== "sum" && measure.agg !== "count") {
    return `measure ${measure.name} uses ${measure.agg}, which is never additive`;
  }
  if (measure.agg === "sum" && LEVEL_NAME.test(label)) {
    return `measure ${measure.name} looks like a level (balance, headcount, stock): declare it semi_additive`;
  }
  if (measure.agg === "sum" && (RATE_NAME.test(label) || column.semantic === "percent")) {
    return `measure ${measure.name} looks like a rate or unit value: make it non_additive or a metric from parts`;
  }
  return null;
}

function measureProblems(measure: Measure, column: Column | undefined): string[] {
  if (!column) return [`measure ${measure.name} uses unknown column ${measure.column}`];
  const counts = measure.agg === "count" || measure.agg === "count_distinct";
  if (!counts && column.physical !== "number") {
    return [`measure ${measure.name} needs a numeric column; ${column.id} is ${column.physical}`];
  }
  const problem = additivityProblem(measure, column);
  return problem ? [problem] : [];
}

function dimensionProblem(name: string, column: Column, timeGrain: string | undefined): string | null {
  if (column.specialCategory) return `dimension ${name} is a special-category column and cannot be used`;
  if (column.masked) return `dimension ${name} is personal data (${column.id}) and cannot be used`;
  if (timeGrain && column.physical !== "date")
    return `dimension ${name} has a timeGrain, but ${column.id} is not a date column`;
  return null;
}

function dimensionProblems(def: CubeDefinition, columns: Map<string, Column>): string[] {
  return def.dimensions.flatMap((d) => {
    const column = columns.get(d.column);
    if (!column) return [`dimension ${d.name} uses unknown column ${d.column}`];
    const problem = dimensionProblem(d.name, column, d.timeGrain);
    return problem ? [problem] : [];
  });
}

/**
 * A row count is a level (semi-additive) only on a real snapshot, where the same entity (the grain's first column)
 * comes back period after period. On a list with one row per entity, counting rows by hire month counts hires,
 * which add up: calling it semi-additive would show only the last month.
 */
function countLevelProblems(def: CubeDefinition, table: Table): string[] {
  const entity = table.columns.findIndex((c) => c.id === grainColumns(def)[0]);
  const values = table.values[entity] ?? [];
  const repeats = new Set(values.map((v) => JSON.stringify(v))).size < 0.9 * values.length;
  return def.measures
    .filter((m) => (m.agg === "count" || m.agg === "count_distinct") && m.additivity === "semi_additive")
    .flatMap((m) =>
      repeats
        ? []
        : [
            `measure ${m.name} counts rows of a list with one row per entity, which add up: declare it additive`,
          ],
    );
}

export function validateCube(def: CubeDefinition, table: Table): string[] {
  const index = new Map(table.columns.map((c, i) => [c.id, i]));
  const columns = new Map(table.columns.map((c) => [c.id, c]));
  const needsTime = def.measures.some((m) => m.additivity === "semi_additive");
  return [
    ...(def.table === table.id ? [] : [`definition is for table ${def.table}, not ${table.id}`]),
    ...grainProblems(def, table, index),
    ...dimensionProblems(def, columns),
    ...def.measures.flatMap((m) => measureProblems(m, columns.get(m.column))),
    ...countLevelProblems(def, table),
    ...(needsTime && !timeDimension(def, table) ? ["semi-additive measures need a date dimension"] : []),
  ];
}
